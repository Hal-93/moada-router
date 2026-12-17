//! `app/routes/` のファイル名から React Router v7 互換（flat routes）のルート定義を作る。

use serde::{Deserialize, Serialize};
use std::io;
use std::path::Path;

/// 1 つのルートモジュール。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    /// `root` または `routes/<ファイル名>`
    pub id: String,
    pub parent_id: Option<String>,
    /// 親からの相対パス。`None` はパスなしのレイアウト、またはインデックスルート。
    pub path: Option<String>,
    pub index: bool,
    /// `app/` からの相対パス
    pub file: String,
}

const EXTS: &[&str] = &["tsx", "ts", "jsx", "js"];

/// `app_dir`（通常は `app/`）を走査してルート一覧を返す。先頭は必ず `root`。
pub fn discover_routes(app_dir: &Path) -> io::Result<Vec<Route>> {
    let root_file = EXTS
        .iter()
        .map(|e| format!("root.{e}"))
        .find(|f| app_dir.join(f).is_file())
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                format!("{} に root.tsx が見つかりません", app_dir.display()),
            )
        })?;

    let mut entries = Vec::new();
    let routes_dir = app_dir.join("routes");
    if routes_dir.is_dir() {
        for entry in std::fs::read_dir(&routes_dir)? {
            let entry = entry?;
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().into_owned();
            if file_name.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                // フォルダ形式: routes/users.$id/route.tsx
                if let Some(f) = EXTS
                    .iter()
                    .map(|e| format!("route.{e}"))
                    .find(|f| path.join(f).is_file())
                {
                    entries.push((file_name.clone(), format!("routes/{file_name}/{f}")));
                }
            } else if let Some((stem, ext)) = file_name.rsplit_once('.') {
                if EXTS.contains(&ext) && !stem.is_empty() {
                    entries.push((stem.to_string(), format!("routes/{file_name}")));
                }
            }
        }
    }
    Ok(routes_from_names(&root_file, entries))
}

/// `(ルート名, ファイル)` の一覧からルート定義を作る。ルート名は拡張子を除いたファイル名。
pub fn routes_from_names(root_file: &str, mut entries: Vec<(String, String)>) -> Vec<Route> {
    entries.sort();
    let segmented: Vec<Vec<String>> = entries.iter().map(|(n, _)| split_segments(n)).collect();

    let mut routes = vec![Route {
        id: "root".into(),
        parent_id: None,
        path: Some(String::new()),
        index: false,
        file: root_file.to_string(),
    }];

    for (i, (name, file)) in entries.iter().enumerate() {
        let segs = &segmented[i];
        // 親 = セグメント列がこのルートの真の接頭辞になっている、最も長いルート
        let parent = segmented
            .iter()
            .enumerate()
            .filter(|(j, p)| *j != i && p.len() < segs.len() && segs.starts_with(p))
            .max_by_key(|(_, p)| p.len())
            .map(|(j, _)| j);

        let (full, index) = url_parts(segs);
        let (parent_id, rel) = match parent {
            Some(j) => {
                let (parent_full, _) = url_parts(&segmented[j]);
                let rel = if full.starts_with(&parent_full) {
                    full[parent_full.len()..].to_vec()
                } else {
                    full.clone()
                };
                (format!("routes/{}", entries[j].0), rel)
            }
            None => ("root".to_string(), full),
        };

        routes.push(Route {
            id: format!("routes/{name}"),
            parent_id: Some(parent_id),
            path: if rel.is_empty() { None } else { Some(rel.join("/")) },
            index,
            file: file.clone(),
        });
    }
    routes
}

/// `.` で区切る。`[...]` の中の `.` は区切りとして扱わない。
fn split_segments(name: &str) -> Vec<String> {
    let mut segs = Vec::new();
    let mut cur = String::new();
    let mut depth = 0u32;
    for c in name.chars() {
        match c {
            '[' => {
                depth += 1;
                cur.push(c);
            }
            ']' => {
                depth = depth.saturating_sub(1);
                cur.push(c);
            }
            '.' if depth == 0 => segs.push(std::mem::take(&mut cur)),
            _ => cur.push(c),
        }
    }
    segs.push(cur);
    segs
}

/// セグメント列から URL のパス部分（`:id`、`*`、`foo?` 形式）と、インデックスルートかどうかを返す。
fn url_parts(segs: &[String]) -> (Vec<String>, bool) {
    let mut parts = Vec::new();
    let mut index = false;
    for (i, seg) in segs.iter().enumerate() {
        if seg == "_index" {
            index = i == segs.len() - 1;
            continue;
        }
        if seg.starts_with('_') {
            continue; // パスなしのレイアウト
        }
        let seg = match seg.strip_suffix('_') {
            Some(s) if !s.is_empty() => s, // users_ → users（ネストしない）
            _ => seg.as_str(),
        };
        if !seg.is_empty() {
            parts.push(convert_segment(seg));
        }
    }
    (parts, index)
}

fn convert_segment(seg: &str) -> String {
    if let Some(inner) = seg.strip_prefix('(').and_then(|s| s.strip_suffix(')')) {
        return format!("{}?", convert_segment(inner));
    }
    if seg == "$" {
        return "*".into();
    }
    if let Some(name) = seg.strip_prefix('$') {
        return format!(":{name}");
    }
    seg.chars().filter(|c| *c != '[' && *c != ']').collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn route<'a>(routes: &'a [Route], id: &str) -> &'a Route {
        routes.iter().find(|r| r.id == id).unwrap()
    }

    #[test]
    fn flat_routes_convention() {
        let names = [
            "_index", "about", "users", "users._index", "users.$id", "users_.new", "_auth",
            "_auth.login", "$", "($lang).docs", "sitemap[.]xml",
        ];
        let entries = names
            .iter()
            .map(|n| (n.to_string(), format!("routes/{n}.tsx")))
            .collect();
        let routes = routes_from_names("root.tsx", entries);

        let r = route(&routes, "routes/_index");
        assert_eq!((r.parent_id.as_deref(), r.path.as_deref(), r.index), (Some("root"), None, true));

        let r = route(&routes, "routes/users.$id");
        assert_eq!((r.parent_id.as_deref(), r.path.as_deref()), (Some("routes/users"), Some(":id")));

        let r = route(&routes, "routes/users._index");
        assert_eq!((r.parent_id.as_deref(), r.path.as_deref(), r.index), (Some("routes/users"), None, true));

        let r = route(&routes, "routes/users_.new");
        assert_eq!((r.parent_id.as_deref(), r.path.as_deref()), (Some("root"), Some("users/new")));

        let r = route(&routes, "routes/_auth");
        assert_eq!(r.path, None);
        let r = route(&routes, "routes/_auth.login");
        assert_eq!((r.parent_id.as_deref(), r.path.as_deref()), (Some("routes/_auth"), Some("login")));

        assert_eq!(route(&routes, "routes/$").path.as_deref(), Some("*"));
        assert_eq!(route(&routes, "routes/($lang).docs").path.as_deref(), Some(":lang?/docs"));
        assert_eq!(route(&routes, "routes/sitemap[.]xml").path.as_deref(), Some("sitemap.xml"));
    }
}
