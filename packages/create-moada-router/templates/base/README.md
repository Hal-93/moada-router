# {{name}}

[MoadaRouter](https://github.com/moada-router/moada-router) で作ったアプリです。

## 開発

```bash
{{run}} dev
```

http://localhost:3000 を開きます。`app/` 以下のファイルを保存すると、ブラウザが自動で読み込み直します。

## 本番

```bash
{{run}} build
{{run}} start
```

## 構成

```
app/
├── root.tsx          すべてのページを包むレイアウト
├── app.css           サイト全体の CSS
└── routes/
    ├── _index.tsx    /
    └── about.tsx     /about
public/               そのまま配信するファイル
```

詳しい使い方は MoadaRouter のドキュメントを見てください。
