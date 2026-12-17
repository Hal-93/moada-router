//! ネストしたルートの URL マッチング。React Router の `matchRoutes` と同じランキングを使う。

use crate::routes::Route;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, PartialEq, Eq)]
enum Seg {
    Static(String),
    Param(String),
    Splat,
}

#[derive(Debug, Clone)]
struct ChainItem {
    route: usize,
    /// このルートまでに消費する URL セグメント数
    consumed: usize,
    /// このルートまででスプラットを含むか
    splat: bool,
}

#[derive(Debug, Clone)]
struct Branch {
    segs: Vec<Seg>,
    score: i32,
    order: usize,
    chain: Vec<ChainItem>,
}

/// マッチした 1 ルート分の結果。外側（root）から順に並ぶ。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteMatch {
    pub route_id: String,
    pub params: BTreeMap<String, String>,
    pub pathname: String,
}

/// マッチング用に前処理したルートツリー。作成後は読み取り専用なのでスレッド間で共有できる。
#[derive(Debug, Clone)]
pub struct RouteTree {
    routes: Vec<Route>,
    branches: Vec<Branch>,
}

const STATIC: i32 = 10;
const DYNAMIC: i32 = 3;
const EMPTY: i32 = 1;
const INDEX: i32 = 2;
const SPLAT_PENALTY: i32 = -2;

impl RouteTree {
    pub fn new(routes: Vec<Route>) -> Self {
        let mut children: HashMap<Option<&str>, Vec<usize>> = HashMap::new();
        for (i, r) in routes.iter().enumerate() {
            children.entry(r.parent_id.as_deref()).or_default().push(i);
        }
        let mut branches = Vec::new();
        let mut ctx = Flatten { routes: &routes, children: &children, out: &mut branches };
        for &root in children.get(&None).map(Vec::as_slice).unwrap_or(&[]) {
            ctx.walk(root, &[], &[]);
        }
        // スコアの高い順。同点なら定義順（子が親より先）。
        branches.sort_by(|a, b| b.score.cmp(&a.score).then(a.order.cmp(&b.order)));
        Self { routes, branches }
    }

    pub fn routes(&self) -> &[Route] {
        &self.routes
    }

    /// クライアントに渡すマニフェスト（JSON）
    pub fn manifest_json(&self) -> String {
        serde_json::to_string(&self.routes).expect("Route は必ずシリアライズできる")
    }

    /// `pathname` にマッチするルートを外側から順に返す。マッチしなければ `None`。
    pub fn match_path(&self, pathname: &str) -> Option<Vec<RouteMatch>> {
        let raw: Vec<&str> = pathname.split('/').filter(|s| !s.is_empty()).collect();
        let decoded: Vec<String> = raw.iter().map(|s| percent_decode(s)).collect();

        for b in &self.branches {
            let Some(params) = match_segments(&b.segs, &raw, &decoded) else {
                continue;
            };
            let matches = b
                .chain
                .iter()
                .map(|c| {
                    let used = if c.splat { raw.len() } else { c.consumed };
                    RouteMatch {
                        route_id: self.routes[c.route].id.clone(),
                        params: params.clone(),
                        pathname: format!("/{}", raw[..used].join("/")),
                    }
                })
                .collect();
            return Some(matches);
        }
        None
    }
}

struct Flatten<'a> {
    routes: &'a [Route],
    children: &'a HashMap<Option<&'a str>, Vec<usize>>,
    out: &'a mut Vec<Branch>,
}

impl Flatten<'_> {
    /// `parts` は (パス部分, それを持つチェーン上の位置)
    fn walk(&mut self, idx: usize, parent_parts: &[(String, usize)], parent_chain: &[usize]) {
        let route = &self.routes[idx];
        let pos = parent_chain.len();
        let mut parts = parent_parts.to_vec();
        if let Some(p) = &route.path {
            parts.extend(p.split('/').filter(|s| !s.is_empty()).map(|s| (s.to_string(), pos)));
        }
        let mut chain = parent_chain.to_vec();
        chain.push(idx);

        let kids = self.children.get(&Some(route.id.as_str())).cloned().unwrap_or_default();
        for k in kids {
            self.walk(k, &parts, &chain);
        }

        // パスを持たないルートは、インデックスルートでない限り単独ではマッチしない
        if route.path.is_none() && !route.index {
            return;
        }
        for variant in explode_optional(&parts) {
            let segs: Vec<Seg> = variant.iter().map(|(p, _)| parse_seg(p)).collect();
            let has_splat = segs.contains(&Seg::Splat);
            let mut score = segs.len() as i32 + 1 + EMPTY;
            if has_splat {
                score += SPLAT_PENALTY;
            }
            if route.index {
                score += INDEX;
            }
            for s in &segs {
                score += match s {
                    Seg::Static(_) => STATIC,
                    Seg::Param(_) => DYNAMIC,
                    Seg::Splat => 0,
                };
            }
            let items = chain
                .iter()
                .enumerate()
                .map(|(cpos, &ri)| {
                    let owned: Vec<&Seg> = variant
                        .iter()
                        .zip(&segs)
                        .filter(|((_, owner), _)| *owner <= cpos)
                        .map(|(_, s)| s)
                        .collect();
                    ChainItem {
                        route: ri,
                        splat: owned.contains(&&Seg::Splat),
                        consumed: owned.iter().filter(|s| ***s != Seg::Splat).count(),
                    }
                })
                .collect();
            let order = self.out.len();
            self.out.push(Branch { segs, score, order, chain: items });
        }
    }
}

/// `:lang?/docs` → [`:lang/docs`, `docs`]
fn explode_optional(parts: &[(String, usize)]) -> Vec<Vec<(String, usize)>> {
    let mut acc: Vec<Vec<(String, usize)>> = vec![Vec::new()];
    for (p, owner) in parts {
        match p.strip_suffix('?') {
            Some(req) => {
                let mut next = Vec::with_capacity(acc.len() * 2);
                for v in &acc {
                    let mut with = v.clone();
                    with.push((req.to_string(), *owner));
                    next.push(with);
                    next.push(v.clone());
                }
                acc = next;
            }
            None => acc.iter_mut().for_each(|v| v.push((p.clone(), *owner))),
        }
    }
    acc
}

fn parse_seg(p: &str) -> Seg {
    if p == "*" {
        Seg::Splat
    } else if let Some(name) = p.strip_prefix(':') {
        Seg::Param(name.to_string())
    } else {
        Seg::Static(p.to_string())
    }
}

fn match_segments(segs: &[Seg], raw: &[&str], decoded: &[String]) -> Option<BTreeMap<String, String>> {
    let mut params = BTreeMap::new();
    let mut i = 0;
    for seg in segs {
        match seg {
            Seg::Splat => {
                params.insert("*".to_string(), decoded[i.min(decoded.len())..].join("/"));
                return Some(params);
            }
            Seg::Static(s) => {
                // React Router と同じく大文字小文字を区別しない
                if i >= raw.len() || !decoded[i].eq_ignore_ascii_case(s) {
                    return None;
                }
            }
            Seg::Param(name) => {
                if i >= raw.len() {
                    return None;
                }
                params.insert(name.clone(), decoded[i].clone());
            }
        }
        i += 1;
    }
    (i == raw.len()).then_some(params)
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = |b: u8| (b as char).to_digit(16);
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::routes_from_names;

    fn tree() -> RouteTree {
        let names = [
            "_index", "about", "users", "users._index", "users.$id", "users_.new", "_auth",
            "_auth.login", "$", "($lang).docs",
        ];
        let entries = names
            .iter()
            .map(|n| (n.to_string(), format!("routes/{n}.tsx")))
            .collect();
        RouteTree::new(routes_from_names("root.tsx", entries))
    }

    fn ids(m: &[RouteMatch]) -> Vec<&str> {
        m.iter().map(|m| m.route_id.as_str()).collect()
    }

    #[test]
    fn index_routes() {
        let t = tree();
        assert_eq!(ids(&t.match_path("/").unwrap()), ["root", "routes/_index"]);
        assert_eq!(
            ids(&t.match_path("/users").unwrap()),
            ["root", "routes/users", "routes/users._index"]
        );
    }

    #[test]
    fn dynamic_and_nested() {
        let t = tree();
        let m = t.match_path("/users/42").unwrap();
        assert_eq!(ids(&m), ["root", "routes/users", "routes/users.$id"]);
        assert_eq!(m[2].params["id"], "42");
        assert_eq!(m[0].pathname, "/");
        assert_eq!(m[1].pathname, "/users");
        assert_eq!(m[2].pathname, "/users/42");
    }

    #[test]
    fn static_beats_dynamic_and_trailing_underscore_escapes_layout() {
        let t = tree();
        assert_eq!(ids(&t.match_path("/users/new").unwrap()), ["root", "routes/users_.new"]);
    }

    #[test]
    fn pathless_layout() {
        let t = tree();
        assert_eq!(
            ids(&t.match_path("/login").unwrap()),
            ["root", "routes/_auth", "routes/_auth.login"]
        );
    }

    #[test]
    fn optional_segments() {
        let t = tree();
        let m = t.match_path("/docs").unwrap();
        assert_eq!(ids(&m), ["root", "routes/($lang).docs"]);
        assert!(!m[1].params.contains_key("lang"));
        let m = t.match_path("/ja/docs").unwrap();
        assert_eq!(m[1].params["lang"], "ja");
    }

    #[test]
    fn splat_and_case_and_decoding() {
        let t = tree();
        let m = t.match_path("/nope/x%20y").unwrap();
        assert_eq!(ids(&m), ["root", "routes/$"]);
        assert_eq!(m[1].params["*"], "nope/x y");
        assert_eq!(m[1].pathname, "/nope/x%20y");
        assert_eq!(ids(&t.match_path("/ABOUT/").unwrap()), ["root", "routes/about"]);
    }

    #[test]
    fn percent_decode_handles_bad_input() {
        assert_eq!(percent_decode("%E3%81%82"), "あ");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }
}
