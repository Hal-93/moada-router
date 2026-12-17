//! サーバーの JS に渡す環境変数（`process.env`）。
//!
//! プロセスの環境変数に、アプリのフォルダの `.env` を足したもの。同じ名前があればプロセスの環境変数を優先する。

use std::collections::BTreeMap;
use std::path::Path;

/// `process.env` に入れる JSON を作る
pub fn load(root: &Path) -> String {
    let mut vars: BTreeMap<String, String> = BTreeMap::new();
    if let Ok(text) = std::fs::read_to_string(root.join(".env")) {
        vars.extend(parse(&text));
    }
    // UTF-8 でない値（std::env::vars() だと panic する）は JS に渡せないので飛ばす
    vars.extend(std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))));
    serde_json::to_string(&vars).expect("文字列の表は必ず JSON にできる")
}

/// `KEY=VALUE` の行を読む。`#` で始まる行と空行は飛ばす。`export ` は無視する。
/// 値は `"..."`（`\n` などのエスケープあり）か `'...'`（そのまま）で囲める。囲まない値は ` #` 以降をコメントとして捨てる
pub fn parse(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line = line.strip_prefix("export ").unwrap_or(line);
        let Some((key, value)) = line.split_once('=') else { continue };
        let key = key.trim();
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        let value = value.trim();
        let value = if let Some(rest) = value.strip_prefix('"') {
            let inner = rest.rsplit_once('"').map(|(v, _)| v).unwrap_or(rest);
            let mut s = String::new();
            let mut chars = inner.chars();
            while let Some(c) = chars.next() {
                if c != '\\' {
                    s.push(c);
                    continue;
                }
                match chars.next() {
                    Some('n') => s.push('\n'),
                    Some('r') => s.push('\r'),
                    Some('t') => s.push('\t'),
                    Some(o) => s.push(o),
                    None => s.push('\\'),
                }
            }
            s
        } else if let Some(rest) = value.strip_prefix('\'') {
            rest.rsplit_once('\'').map(|(v, _)| v).unwrap_or(rest).to_string()
        } else {
            value.split(" #").next().unwrap_or("").trim_end().to_string()
        };
        out.push((key.to_string(), value));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn parses_dotenv() {
        let got = parse(
            "# コメント\nA=1\nexport B = two words # 注釈\nC=\"x\\ny # そのまま\"\nD='$NOT \\n'\nbad line\nE=\n",
        );
        let want: Vec<(String, String)> = [
            ("A", "1"),
            ("B", "two words"),
            ("C", "x\ny # そのまま"),
            ("D", "$NOT \\n"),
            ("E", ""),
        ]
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        assert_eq!(got, want);
    }
}
