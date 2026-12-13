# takanorip
Kanmu, inc. Design Manager
https://takanorip.com

## PDFビューワー

R2 バケット `takanorip-pdfs` の PDF を、ページを崩さずにプレビューする。配信は Worker の `GET /pdfs/<key>`。バケット自体は公開しない。書き込み API はなく、アップロードは Wrangler から行う。

```bash
npm install
npm run dev
```

別ターミナルでローカルバケットへ入れる。

```bash
npx wrangler r2 object put takanorip-pdfs/slides/talk.pdf \
  --file talk.pdf --content-type application/pdf --local -y
```

ブラウザは <http://localhost:5173/?key=slides/talk.pdf>。一覧は `/`。

本番バケットは初回デプロイ前に作る。

```bash
npx wrangler r2 bucket create takanorip-pdfs
npx wrangler r2 object put takanorip-pdfs/slides/talk.pdf \
  --file talk.pdf --content-type application/pdf --remote -y
npm run deploy
```

Worker に届く人は、バケット内の `.pdf` を読める。公開範囲は Worker の前に置く。
