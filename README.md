# note-grader

[![GitHub release](https://img.shields.io/github/v/release/jsglazer/note-grader?logo=github)](https://github.com/jsglazer/note-grader/releases)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/jsglazer/note-grader/blob/main/LICENSE)
[![Made with Claude](https://img.shields.io/badge/Made_with-Claude-D97756?logo=anthropic)](https://claude.ai)
[![Gemini Flash Antigravity](https://img.shields.io/badge/Gemini%20Flash-Antigravity-4f86f7?logo=google-gemini&logoColor=white)](https://github.com/google-gemini)
[![CI](https://github.com/jsglazer/note-grader/actions/workflows/ci.yml/badge.svg)](https://github.com/jsglazer/note-grader/actions/workflows/ci.yml)
[![CodeQL](https://github.com/jsglazer/note-grader/actions/workflows/codeql.yml/badge.svg)](https://github.com/jsglazer/note-grader/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/jsglazer/note-grader/badge)](https://securityscorecards.dev/viewer/?uri=github.com/jsglazer/note-grader)

An Obsidian plugin that grades your research notes, from Zotero or any other source, using an AI language model and helps you improve your academic analysis. Supports Claude, OpenAI, Google Gemini, and local LLMs (Ollama, LM Studio).

## Workflow

1. Open a research note in Obsidian (synced from Zotero, or not — see [Sources](#sources))
2. Trigger **Review note** (ribbon icon or command palette)
3. The active AI provider grades your note on four criteria (0–100):
   - Main idea correctly identified
   - Major points captured
   - Accuracy (no significant errors)
   - Depth and critical insight
4. **If score ≥ threshold** — a modal shows your grade with four options:
   - **Stop** — close, nothing written
   - **Retry** — open the source item in Zotero to keep working
   - **AI Notes** — append the AI's full analysis of the paper (`# Claude Notes`, or `# Gemini Notes` etc. for other providers): a summary plus each of your note sections
   - **AI Review** — appends a separate `# Claude Review` section listing what you missed or got wrong per section; your original text is never modified
   - Output always goes to the note that was graded, even if you have switched notes since
5. **If score < threshold** — "Do better!" with your score; OK opens the item in Zotero

## Sources

In **PDF-assisted** mode the plugin reads the item's PDF from Zotero. If it can't (Zotero is closed, the item has no PDF, the file is missing or unreadable), it asks you for a source instead:

- **From a URL** — a PDF or web page that opens without a login
- **From a file** — PDF, HTML, Markdown, or plain text
- **Grade without a source** — use your notes alone

A note with no citation key in its properties isn't linked to Zotero, so it gets the same prompt in either grading mode. Notes linked to Zotero are never prompted in **Note-only** mode.

Sources longer than **Maximum source length** are cut to that length, with a notice. If the model still rejects the request as too long, the review continues with your notes only.

## Privacy and network use

- **Your AI provider:** each review sends the graded note sections, plus the source text when one is used, to the provider you selected (Anthropic, OpenAI, Google, or your own OpenAI-compatible server). **AI Notes** and **AI Review** send them again. With Claude, source text is also held in Anthropic's short-lived prompt cache to lower the cost of those follow-up calls.
- **Source URLs:** a URL you enter is downloaded directly from that site.
- **Zotero:** PDF lookup talks only to Zotero on your own computer (`127.0.0.1:23119`).
- **Nothing else:** no telemetry.
- **API keys are stored unencrypted** in `.obsidian/plugins/note-grader/data.json`, so they travel with vault sync and backups. Keep that file out of shared vaults and git.
- **Unencrypted endpoints:** settings show a warning if an OpenAI-compatible base URL uses `http://` to another computer.
- **AI output is neutralised before it is written to a note:** code, HTML, embeds, and app links are defused, so text hidden in a paper can't make the AI plant something that runs.

## Requirements

- [Obsidian](https://obsidian.md) v1.4+
- [Zotero](https://www.zotero.org) with [Better BibTeX](https://retorque.re/zotero-better-bibtex/) (required for PDF-assisted mode)
- [Enhanced Notes](https://github.com/jsglazer/enhanced-notes) Zotero plugin (syncs notes to Obsidian with `CitationKey` and `itemKey` properties) — optional; only needed for Zotero-linked notes
- An API key for your chosen provider (not required for local LLMs)
- Python 3 + `pymupdf` + `ocrmypdf` (scanned PDFs only)

## AI Provider

Select your provider in **Settings → AI Provider → Provider**. Only the fields for the active provider are shown.

### Claude (Anthropic) — default

1. Get an API key from [console.anthropic.com](https://console.anthropic.com)
2. Set **Provider** to `Claude (Anthropic)`
3. Paste the key into **Anthropic API key**
4. Choose a model (Sonnet 4.6 is the default; Opus 4.8 is more capable but slower and more expensive)

| Model | Speed | Cost | Best for |
|---|---|---|---|
| Claude Sonnet 4.6 | Fast | Mid | Daily use |
| Claude Opus 4.8 | Slower | Higher | Demanding analysis |
| Claude Haiku 4.5 | Fastest | Lowest | Quick checks |

### OpenAI

1. Get an API key from [platform.openai.com](https://platform.openai.com)
2. Set **Provider** to `OpenAI`
3. Paste the key into **OpenAI API key**
4. Choose a model

| Model | Speed | Cost | Best for |
|---|---|---|---|
| GPT-4o | Fast | Mid | Daily use |
| GPT-4o mini | Fastest | Lowest | Quick checks |
| GPT-4 Turbo | Mid | Higher | Demanding analysis |
| GPT-3.5 Turbo | Fast | Lowest | Budget option |

### Google Gemini

1. Get an API key from [aistudio.google.com](https://aistudio.google.com)
2. Set **Provider** to `Google Gemini`
3. Paste the key into **Gemini API key**
4. Choose a model

| Model | Speed | Cost | Best for |
|---|---|---|---|
| Gemini 3.8 Flash (default) | Fast | Mid | Daily use |
| Gemini 3.5 Flash-Lite | Fastest | Lowest | Quick checks |
| Gemini 4 Carbon | Slower | Higher | Demanding analysis |

### OpenAI-compatible (local LLMs — Ollama, LM Studio, etc.)

Run any model locally with no API key and no per-request cost. Requires downloading and running a local inference server first.

**Ollama** ([ollama.com](https://ollama.com)):

```bash
# Install Ollama, then pull a model
ollama pull llama3.2        # ~2 GB, good all-rounder
ollama pull mistral         # ~4 GB, strong at structured output
ollama pull phi4            # ~8 GB, excellent reasoning

# Ollama starts automatically and serves at http://localhost:11434
```

**LM Studio** ([lmstudio.ai](https://lmstudio.ai)): download a GGUF model from the app, then start the local server from the Developer tab. Default URL is `http://localhost:1234/v1`.

**Plugin settings:**

| Setting | Ollama | LM Studio |
|---|---|---|
| Provider | OpenAI-compatible | OpenAI-compatible |
| Base URL | `http://localhost:11434/v1` | `http://localhost:1234/v1` |
| API key | *(leave blank)* | *(leave blank)* |
| Model name | Exact name as pulled, e.g. `llama3.2` | Exact model name shown in LM Studio |

**Model name tips:**
- Ollama: `ollama list` in Terminal shows what you have installed
- LM Studio: the model name shown in the Developer tab's model selector
- Use models with at least 7B parameters for reliable JSON output; 13B+ recommended for best results

## Settings reference

### AI Provider

| Setting | Description |
|---|---|
| Provider | Which AI backend to use: Claude, OpenAI, OpenAI-compatible, or Gemini |
| Anthropic API key | Your Anthropic key (Claude provider only) |
| Claude model | Sonnet 4.6 / Opus 4.8 / Haiku 4.5 |
| OpenAI API key | Your OpenAI key (OpenAI provider only) |
| OpenAI model | GPT-4o / GPT-4o mini / GPT-4 Turbo / GPT-3.5 Turbo |
| Base URL | Endpoint for OpenAI-compatible servers |
| API key (optional) | Auth key for OpenAI-compatible servers; leave blank for Ollama / LM Studio |
| Model name | Exact model name for OpenAI-compatible servers |
| Gemini API key | Your Google AI Studio key (Gemini provider only) |
| Gemini model | 3.8 Flash / 3.5 Flash-Lite / 4 Carbon |

### Grading

| Setting | Default | Description |
|---|---|---|
| Grade threshold | 75 | Minimum score to pass |
| Grading mode | Note-only | Note-only or PDF-assisted |
| Maximum source length | 100000 | Longest source text to send, in tokens (about 4 characters each) |

### PDF extraction

| Setting | Default | Description |
|---|---|---|
| PDF extraction script | *(blank)* | Path to `pdf_to_markdown.py` |
| Use venv | off | Use a Python virtual environment |
| venv path | *(blank)* | Path to venv root |
| Use OCR | on | Run Tesseract OCR (needed for scanned PDFs) |

### Other

| Setting | Default | Description |
|---|---|---|
| Zotero citation key field | CitationKey | Frontmatter field with the Better BibTeX citation key |
| Note sections | Persistent Notes, Core Claims, … | Comma-separated section headings |
| AI note template | *(blank)* | Layout of the AI Notes section. Blank means a summary plus every section. Placeholders: `{{summary}}`, `{{grade}}`, and one per section, e.g. `{{core_claims}}`; sections without a placeholder are left out |

## Note Format

The plugin looks for whatever section headings you configure in **Settings → Note sections**. The default set matches the Enhanced Notes starter template:

```
## Persistent Notes
## Core Claims
## Methodology
## Critiques
## Questions
## General Notes
## References
```

If your notes use different headings (e.g. `## Main Argument`, `## Methods`, `## Critique`), update the Note sections setting to match. A section runs until the next heading of the same or a higher level, so sub-headings inside it are graded too. The plugin shows an error if any configured section is missing from the active note.

## Python Setup (Mac, scanned PDFs only)

A Python script extracts and OCRs scanned PDFs. You only need this for scans — born-digital PDFs, web pages, and note-only grading require nothing.

### 1. Install Homebrew (if you don't have it)

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2. Install Python 3

```bash
brew install python
python3 --version
```

### 3. Install OCR dependencies

```bash
brew install tesseract ghostscript
```

For non-English papers:

```bash
brew install tesseract-lang
```

### 4. Create a virtual environment

```bash
python3 -m venv /Users/you/Dev/.venv
```

### 5. Install the Python packages

```bash
/Users/you/Dev/.venv/bin/pip install pymupdf ocrmypdf
```

### 6. Configure the plugin settings

In Obsidian → Settings → Note Grader:

| Setting | Value |
|---|---|
| Grading mode | PDF-assisted |
| PDF extraction script path | `/path/to/pdf_to_markdown.py` |
| Use Python virtual environment | on |
| venv path | `/Users/you/Dev/.venv` |
| Use OCR | on (leave on unless you only ever read born-digital PDFs) |

The green/red dot next to each path field confirms whether the plugin can find the file. Both dots should be green before you run a review.

### Notes

- The plugin auto-detects whether a PDF needs OCR. Born-digital PDFs are extracted in-process without calling the Python script. The script is only invoked for scanned PDFs, on a temporary copy, so nothing is written to your Zotero storage.
- OCR is slow — 15–30 seconds for a typical 20-page paper. This is normal.
- If the dot next to the venv path is red, check that the path is the venv *root* (the folder containing `bin/`), not the `bin/python3` file itself.

## License

MIT
