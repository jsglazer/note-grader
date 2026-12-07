# Security Policy

## Supported versions

Only the latest released version of Note Grader receives fixes. Please update to
the newest release before reporting an issue.

## Reporting a vulnerability

Please report security issues privately rather than opening a public issue:

- Use GitHub's **"Report a vulnerability"** button (Security tab → Privately report
  a vulnerability): <https://github.com/jsglazer/note-grader/security/advisories/new>
- or open a regular issue **without** sensitive details and ask for a private channel.

Please include reproduction steps and the plugin version (see `manifest.json`). We aim
to acknowledge reports within 14 days and to release a fix in a subsequent version.

## Scope & threat model

Note Grader runs inside Obsidian. It reads the research note you review and sends its configured sections, plus the text of the source document when one is used, to an LLM provider **you** configure, using **your own** API key, in order to grade the notes and append the analysis.

- Network requests go only to the LLM endpoint you specify in settings, to source URLs you enter, and to Zotero on your own computer (`127.0.0.1:23119`). The plugin adds no telemetry.
- API keys are stored unencrypted in the plugin's `data.json`, which travels with vault sync and backups; treat it as a secret and do not commit it.
- Source documents and LLM output are treated as untrusted. Code, HTML, embeds, and app links in LLM output are neutralised before it is written to a note.
- Notes are read and written through the Obsidian Vault API. Outside the vault, the plugin reads the PDF that Zotero reports and, for scanned PDFs, runs your configured OCR script (without a shell) on a copy in a private temporary folder.
