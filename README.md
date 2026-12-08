# Zotero SI Merge

A Zotero 8 plugin that appends a paper's supplementary-information (SI) PDFs to its main PDF, so you can read both in one file in Zotero's PDF reader.

- **Automatic:** after you save a paper with the Zotero Connector, once the main PDF and SI PDFs have arrived, they are merged into a new attachment titled `Full Text PDF (with SI)`.
- **Manual:** right-click items (or their PDFs) → **Merge Main PDF and SI**.
- **Annotations move with the pages:** Zotero highlights, notes, ink and image annotations on the original PDFs are copied to the merged PDF at the right page.
- No extra software needed (uses the bundled [pdf-lib](https://github.com/Hopding/pdf-lib)).

## Getting SI attached in the first place

Zotero only downloads SI files when its translators are told to. In the Zotero Connector (browser) preferences → **Advanced** → **Config Editor** → **Add Preference**:

- name: `translators.attachSupplementary`
- value: `true`

Translators that support this include Nature Publishing Group, APS (Physical Review), Silverchair (ACS, AIP, …), ScienceDirect, Cell Press, Frontiers and others.

## Settings

Zotero → Settings → **SI Merge**

| Setting                                  | Default |                                                                                                                   |
| ---------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| Merge automatically after saving a paper | on      | Off = manual merge only                                                                                           |
| Original files                           | Keep    | **Move to Zotero trash** removes the original main and SI PDFs after a verified merge (restorable from the trash) |

Hidden prefs (Config Editor, prefix `extensions.zotero.simerge.`): `quietPeriodMs` (10000), `maxWaitMs` (120000), `newItemWindowMs` (300000).

## How it decides what to merge

- Main PDF: the child PDF titled `Full Text PDF`; otherwise the earliest-added PDF.
- SI: every other PDF stored/linked file, in the order it was added.
- Automatic merge only runs for items created in the last 5 minutes, so adding a PDF to an old item by hand never triggers it.
- Main PDF also matches titles like `ScienceDirect Full Text PDF`, `Accepted Version`, `Preprint PDF`; SI-looking titles (`SM.pdf`, `Supplement 1`, …) are never picked as main if another PDF exists.
- Never merges twice; never touches the originals if anything fails.

## Known limits

- Requires Zotero 8 or later.
- If another SI PDF arrives after a merge, it is appended: a new merged PDF replaces the old one (the old one goes to the Zotero trash).
- Hidden prefs are read at startup; restart Zotero after changing them.

- Non-PDF SI (docx, xlsx, videos, zip) is left as is.
- Encrypted PDFs are skipped.
- In group libraries, moved annotations may be attributed to you.
- Original files are moved to the trash only when the merged page count and annotation count both match.

## 日本語

論文を保存すると、本文PDFの後ろにSIのPDFをつなげた「Full Text PDF (with SI)」を自動で作るZotero 8用プラグインです。右クリックの「本文とSIのPDFを結合」で既存の論文にも使えます。Zoteroの注釈（ハイライト・メモ等）は結合後のPDFの正しいページへ移ります。設定で「元のファイルをZoteroのゴミ箱に移す」も選べます。SIを取り込むには、Zotero Connectorの Config Editor で `translators.attachSupplementary` = `true` を追加してください。

## Development

```
npm install
npm run test:unit   # Node unit tests (no Zotero needed)
npm test            # in-Zotero tests (needs Zotero 8 installed)
npm run build       # .scaffold/build/zotero-si-merge.xpi
```

License: MIT
