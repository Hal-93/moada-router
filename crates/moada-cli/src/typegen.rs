//! ルートごとの型（React Router v7 の `+types`）を `.moada/types/` に生成する。
//!
//! `app/routes/users.$id.tsx` に対して `.moada/types/app/routes/+types/users.$id.ts` を作る。
//! tsconfig.json の `rootDirs: [".", "./.moada/types"]` により、ルートモジュールからは
//! `import type { Route } from "./+types/users.$id"` で読める。

use anyhow::Result;
use moada_core::{discover_routes, Route};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

pub fn run(root: &Path) -> Result<()> {
    let routes = discover_routes(&root.join("app"))?;
    generate(root, &routes)?;
    println!("moada typegen: {} ルート", routes.len());
    Ok(())
}

pub fn generate(root: &Path, routes: &[Route]) -> Result<()> {
    let base = root.join(".moada/types");
    if base.exists() {
        fs::remove_dir_all(&base)?;
    }
    let by_id: HashMap<&str, &Route> = routes.iter().map(|r| (r.id.as_str(), r)).collect();
    for r in routes {
        let file = Path::new(&r.file);
        let dir = file.parent().unwrap_or(Path::new(""));
        let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("route");
        let out_dir = base.join("app").join(dir).join("+types");
        fs::create_dir_all(&out_dir)?;

        // 生成するファイルからプロジェクトのルートまで：+types、app/ 以下のフォルダ、app、.moada/types
        let depth = 1 + dir.components().count() + 1 + 2;
        let module = format!("{}app/{}", "../".repeat(depth), Path::new(dir).join(stem).to_string_lossy().replace('\\', "/"));
        fs::write(out_dir.join(format!("{stem}.ts")), render(&module, &params(r, &by_id)))?;
    }
    Ok(())
}

/// ルートの URL（親ルートを含む）に現れるパラメータ。true は省略可能
fn params(route: &Route, by_id: &HashMap<&str, &Route>) -> Vec<(String, bool)> {
    let mut chain = Vec::new();
    let mut cur = Some(route);
    while let Some(r) = cur {
        chain.push(r);
        cur = r.parent_id.as_deref().and_then(|p| by_id.get(p).copied());
    }
    let mut out: Vec<(String, bool)> = Vec::new();
    for r in chain.iter().rev() {
        for seg in r.path.as_deref().unwrap_or("").split('/') {
            let (seg, optional) = match seg.strip_suffix('?') {
                Some(s) => (s, true),
                None => (seg, false),
            };
            let name = if seg == "*" {
                "*".to_string()
            } else if let Some(n) = seg.strip_prefix(':') {
                n.to_string()
            } else {
                continue;
            };
            if !out.iter().any(|(n, _)| *n == name) {
                out.push((name, optional));
            }
        }
    }
    out
}

fn render(module: &str, params: &[(String, bool)]) -> String {
    let fields: Vec<String> = params
        .iter()
        .map(|(n, opt)| format!("{}{}: string", serde_json::to_string(n).unwrap(), if *opt { "?" } else { "" }))
        .collect();
    let params_ty = if fields.is_empty() { "{}".to_string() } else { format!("{{ {} }}", fields.join("; ")) };
    format!(
        r#"// moada が自動生成したファイルです。編集しないでください
import type * as T from "moada-router";

type Module = typeof import("{module}");
type ServerLoader = Module extends {{ loader: infer L }} ? L : never;
type ServerAction = Module extends {{ action: infer A }} ? A : never;

export type Params = {params_ty};

export namespace Route {{
  export type LoaderArgs = T.LoaderFunctionArgs<Params>;
  export type ActionArgs = T.ActionFunctionArgs<Params>;
  export type ClientLoaderArgs = T.ClientLoaderFunctionArgs<Params, T.SerializeFrom<ServerLoader>>;
  export type ClientActionArgs = T.ClientActionFunctionArgs<Params, T.SerializeFrom<ServerAction>>;
  export type LoaderData = T.RouteLoaderData<Module>;
  export type ActionData = T.RouteActionData<Module>;
  export type ComponentProps = T.RouteComponentProps<Params, Module>;
  export type ErrorBoundaryProps = T.RouteErrorBoundaryProps<Params, Module>;
  export type HydrateFallbackProps = T.RouteHydrateFallbackProps<Params, Module>;
  export type MetaArgs = T.MetaArgs<T.RouteLoaderData<Module>>;
  export type MetaDescriptors = T.MetaDescriptor[];
  export type MetaFunction = (args: MetaArgs) => T.MetaDescriptor[] | undefined;
  export type LinkDescriptors = T.LinkDescriptor[];
  export type LinksFunction = () => T.LinkDescriptor[];
  export type HeadersArgs = T.HeadersArgs;
  export type HeadersFunction = (args: HeadersArgs) => HeadersInit;
  export type ShouldRevalidateFunctionArgs = T.ShouldRevalidateFunctionArgs;
}}
"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use moada_core::routes_from_names;

    #[test]
    fn collects_params_from_parents() {
        let names = ["users", "users.$id", "($lang).docs.$"];
        let routes = routes_from_names("root.tsx", names.iter().map(|n| (n.to_string(), format!("routes/{n}.tsx"))).collect());
        let by_id: HashMap<&str, &Route> = routes.iter().map(|r| (r.id.as_str(), r)).collect();
        let p = params(by_id["routes/users.$id"], &by_id);
        assert_eq!(p, vec![("id".to_string(), false)]);
        let p = params(by_id["routes/($lang).docs.$"], &by_id);
        assert_eq!(p, vec![("lang".to_string(), true), ("*".to_string(), false)]);
    }
}
