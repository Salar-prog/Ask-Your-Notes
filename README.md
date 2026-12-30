# Ask Your Notes

Ask questions about meeting notes and open the passages behind each answer. The local reader works without an API key. Optional model answers are checked against retrieved evidence before display. See [the answer check](CLAIM.md) and its limits below.

![Ask Your Notes with the example library, note picker and suggested questions](docs/screenshot.png)

[View the mobile layout](docs/mobile.png)

[![verify](https://github.com/salar-prog/ask-your-notes/actions/workflows/verify.yml/badge.svg)](https://github.com/salar-prog/ask-your-notes/actions/workflows/verify.yml)

## Run locally

Use Node.js 24. The source app and the offline checks have no package dependencies.

```sh
node serve.mjs
# Open http://127.0.0.1:8080
```

Choose a suggested question to try one of the five examples. Remove the examples from **Settings → Remove samples** at any time. Existing libraries keep their contents, including an empty library.

- **New note** saves a title and text. Click a title to edit or delete the note. Select **Ask this note** to limit the next answer to that source.
- **Add transcript** accepts one speaker line per row. Choose **Summarize** in the editor or select a transcript or **All transcripts** in the question box. Type a question first to focus a summary.
- Enter submits a question. Shift + Enter adds a line. Ctrl + K or ⌘ + K opens note search.
- **History** keeps the latest 40 questions and answers in this browser. Editing or removing a source removes related entries. Use **Clear history** to remove the rest.
- **Settings → Export notes** saves a plain JSON backup, including transcripts. **Import notes** adds records from an exported backup up to 8 MiB, skips identical title, kind and text combinations, and keeps existing notes. Protect backups as carefully as the original notes.

## Optional model configuration

Copy `.env.example` to `.env` for the Node server. Existing environment variables take precedence. Restart after changing them. Never put provider keys in the web assets.

| Variable             | Default                        | Use                                                                                            |
| -------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| `HOST`, `PORT`       | `127.0.0.1`, `8080`            | Node listen address and port                                                                   |
| `UNOROUTER_API_KEY`  | unset                          | Server-held provider key                                                                       |
| `UNOROUTER_MODEL`    | `gpt-oss-120b:free`            | Model pinned for server-funded calls. Choose one enabled for your account.                     |
| `UNOROUTER_BASE_URL` | `https://api.unorouter.com/v1` | Trusted OpenAI-compatible API root. The legacy `UPSTREAM` variable is also supported.          |
| `APP_ACCESS_TOKEN`   | unset                          | Private access token for server-funded calls. Required on Netlify and every non-loopback bind. |

The reader selector in the top bar opens Settings.

- **Local reader** ranks text in the browser. No model request is made.
- **Server key** uses the same-origin proxy. A loopback-only server with a provider key defaults to this mode unless the user has chosen another reader. If an access token is configured, select Server key and enter the token. Use a high-entropy random token distinct from the provider key. Share it only with trusted users who may spend the provider budget.
- **My API key** accepts a model and a key. Keep `/proxy` to send these through the app server to its configured provider. For a direct connection, enter a trusted HTTPS API root that permits CORS from this origin. The browser sends the key and selected text to that destination. Changing the endpoint clears the key field.

Keys and access tokens entered in Settings are held in page memory and forgotten on reload. The app removes the legacy browser key from its previous configuration record when it loads. The optional **Wikipedia** control sends a capitalized topic from a question to English Wikipedia and displays a separate excerpt when available. New libraries default to lookup off.

## Evidence and limitations

The reader ranks sentences by distinct content words shared with the question. It selects up to five sentences and requires at least half the question's content words in the best match. Without enough evidence or a live fact, it abstains without a model call. The local reader quotes the best match and looks for opposing statements. Keyword matching can miss synonyms, paraphrases and multi-step questions.

Model requests include the question, matching passages with their note dates and an optional live fact. Summaries use the first 40 nonempty lines from selected transcripts. The local summary quotes up to three lines. Model summaries request line references such as `[2]`. Invalid line references are discarded. Missing references trigger a warning.

The app checks numeric literals, common currency and scale markers, and recognized date phrases against the evidence. Unsupported figures or dates trigger a local fallback. Unrecognized names and incomplete comparisons can trigger warnings. These checks are heuristics. They cannot establish relationships, verify quotations, recognize every date or unit, or prove that each claim follows from a cited passage. Reformatting a valid figure can cause a false rejection. Check important facts against the linked source.

Notes, transcripts and history use unencrypted, origin-specific browser storage. There is no account or device sync. Clearing site data deletes these records. Choose a stable HTTPS origin and export backups before moving to a different host or port. When storage is unavailable, the app warns that work is temporary.

## Build and deploy

```sh
npm ci
npm run build
npm start
```

The production server uses `dist/`. Only browser assets are published. Node reads the server code and configuration separately. For deployment without development packages, copy `dist/`, `server/` and `serve.mjs` and run `node serve.mjs --production` on Node 24.

- **Node** — terminate TLS at a trusted reverse proxy, preserve the public Host header, set `HOST=0.0.0.0` for a network-facing process, and set `APP_ACCESS_TOKEN` before enabling the server key. Keep the Node listener private to the proxy. Probe `GET /api/config` for health and reader availability. Its JSON contains `key` and `requiresToken` flags and the model name.
- **Netlify** — the included configuration builds `dist/` and maps the API paths to `netlify/functions/api.mjs`. Set the provider variables and access token in the Functions environment. Scope secrets to trusted deployments. The server key is disabled without an access token.
- **Static hosting** — publish `dist/` for the local reader and direct, CORS-enabled providers. The server key and same-origin proxy require Node or the Netlify function. Apply the generated `_headers` policy on hosts that do not consume it automatically.

The proxy accepts JSON POSTs at `/proxy/chat/completions` and `/proxy`. It caps requests at 64 KiB, responses at 256 KiB, output at 400 tokens and provider calls at 25 seconds. It accepts up to 30 requests per client per minute and eight concurrent provider calls per process. A provider 429 starts a credential-and-model cooldown. Identical authorized calls can reuse up to 20 cached answers for ten minutes. Errors fall back to local reading. No automatic retries are sent.

These limits and caches are in process memory and reset on restart or serverless cold start. Node uses the peer address, so callers behind a proxy may share a limit. Netlify uses the function context IP. A shared access token is appropriate for a trusted group. Before allowing untrusted users to spend a shared key, add individual authentication, enforce quotas at the edge and configure provider spend limits. Avoid recording request bodies, authorization headers or access tokens in proxy logs.

## Development and checks

```sh
npm ci
npx playwright install chromium
npm run verify
```

Use `CHROMIUM_PATH` for a custom executable. A system Chromium at `/usr/bin/chromium` is supported if no bundled browser is installed.

| Command            | Purpose                                                                              |
| ------------------ | ------------------------------------------------------------------------------------ |
| `npm run dev`      | Run the source server with Node watch mode                                           |
| `node verify.mjs`  | Check the original reader, transcript and proxy behavior offline                     |
| `npm test`         | Run the offline checks and unit and integration tests with mock providers            |
| `npm run lint`     | Check ESLint rules and Prettier formatting                                           |
| `npm run format`   | Apply Prettier                                                                       |
| `npm run build`    | Bundle and minify browser modules and CSS, copy assets and generate security headers |
| `npm run test:e2e` | Test the production build with Playwright, Chromium and axe                          |
| `npm run verify`   | Lint, test, build and run the browser suite                                          |

The browser modules are in `public/lib/`. The shared API and header policy are in `server/`. Run `node scripts/assets.mjs` after changing the Lucide icon list or updating fonts. Inter, Newsreader and Lucide are self-hosted. Their licenses are included in `public/assets/`.
