---
name: jadeai-resume-export
description: >-
  Converts a raw resume (txt/md/doc/docx/pdf/html/json) into all JadeAI templates
  as PDF and/or Word via the JadeAI CLI, without Docker. Use when the user wants
  one-click multi-template resume export, JadeAI batch render, 全部模板导出,
  or mentions jadeai CLI / 简历模板批量导出.
---

# JadeAI multi-template resume export

## Goal

Take one raw resume file → parse → export **every JadeAI template** (or a selected subset) to PDF/DOCX. Prefer the local CLI; do **not** start Docker unless the user asks for the web UI.

## Prerequisites

1. JadeAI repo available (prefer fork `BigPengSays/JadeAI`, else local clone).
2. `pnpm install` completed in that repo.
3. For **PDF**: local Chrome/Chromium (CLI auto-detects common paths; or set `CHROME_PATH`).
4. For **DOCX only**: no browser required.

Repo path detection (try in order):

- `$JADEAI_ROOT`
- `./JadeAI` under the current workspace
- `~/work/share/**/JadeAI` if present
- Otherwise clone: `git clone https://github.com/BigPengSays/JadeAI.git`

## Workflow

Copy and track:

```
Progress:
- [ ] 1. Locate JadeAI + ensure pnpm deps
- [ ] 2. Confirm input file format
- [ ] 3. Optional: parse-only preview JSON
- [ ] 4. Export all templates
- [ ] 5. Report output paths + failures
```

### 1. Install if needed

```bash
cd "$JADEAI_ROOT"
pnpm install
pnpm jadeai templates   # sanity check
```

### 2. Supported inputs

| Ext | Notes |
|-----|--------|
| `.txt` `.md` | Direct text |
| `.docx` | unzip `word/document.xml` |
| `.doc` | macOS `textutil` |
| `.pdf` | mupdf text extract (scanned PDF needs OCR/`--ai`) |
| `.html` | Strip tags |
| `.json` | JadeAI export (`sections[]`) or parsed schema |

### 3. One-shot export (default)

```bash
pnpm jadeai export "/absolute/path/to/resume.docx" \
  -o "/absolute/path/to/out" \
  --format pdf,docx
```

Outputs: `{out}/{title}-{template}.pdf` and `.docx` for each template (~50).

DOCX-only (faster, no Chrome):

```bash
pnpm jadeai export "/path/resume.txt" -o "/path/out" --format docx
```

Subset:

```bash
pnpm jadeai export "/path/resume.pdf" -o "/path/out" \
  -t classic,modern,ats,professional,minimal --format pdf
```

### 4. Parse preview (optional)

```bash
pnpm jadeai parse "/path/resume.docx" -o "/path/parsed.json"
```

If name/company fields look empty, re-run export with `--ai` when API keys exist:

```bash
export AI_API_KEY=...
export AI_BASE_URL=...   # optional
export AI_MODEL=gpt-4o-mini
pnpm jadeai export "/path/resume.pdf" -o "/path/out" --ai --format pdf,docx
```

### 5. Report to user

- Output directory
- Counts: OK / FAIL
- Note PDF needs Chrome; DOCX does not
- Do not paste full resume PII unless asked

## Rules

- Prefer CLI over Docker/`localhost:3000` for this skill.
- Do not invent work history; only structure what is in the file.
- If heuristic parse is weak, say so and offer `--ai` or a cleaned `.txt`.
- Keep exports under a user-chosen folder (default suggestion: next to the source file as `jadeai-out/`).

## Reference

- CLI entry: `src/cli/main.ts`
- Templates list: `src/lib/constants.ts` → `TEMPLATES`
- Commands: `pnpm jadeai --help`
