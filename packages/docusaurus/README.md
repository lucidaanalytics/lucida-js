# @lucida-analytics/docusaurus

Docusaurus plugin for Lucida. It puts the Lucida loader (`lucida.js` and its `init` call) in every page's `<head>` and
follows client-side navigation, so docs pageviews, autocapture and the rest of the browser SDK work with one config entry.

```sh
npm install @lucida-analytics/docusaurus
```

```js
// docusaurus.config.js
module.exports = {
  plugins: [
    ["@lucida-analytics/docusaurus", {
      apiKey: "lc_pk_YOUR_KEY",                  // public key only; lc_sk_ keys are rejected
      apiHost: "https://capture.lucidace.com",   // optional: capture host (self-hosting / reverse proxy)
      config: { modules: ["heatmaps"] },         // optional: any browser SDK init option
    }],
  ],
};
```

- Options: `apiKey` (required), `apiHost`, `appHost` (where `lucida.js` is served, default `https://lucidace.com`),
  `enableInDevelopment` (default `false`: the snippet loads only in `docusaurus build` output), and `config`, passed to
  `init` as-is (`BrowserConfig` from `@lucida-analytics/browser`).
- Consent defaults to `{ mode: "opt_in" }`: nothing is stored or sent until you call
  `window.lucidaQueue.push(["setConsent", { analytics: true }])`. Set `config.consent` to change that.
- Pageviews: the SDK's default `capturePageview: "history"` already follows Docusaurus navigation. With
  `capturePageview: true` (initial page only) the plugin's client module sends a `$pageview` on each pathname change
  instead, so a page is never counted twice. In-page anchor jumps are not pageviews.
- Exports: default plugin, `validateOptions`, `initScript`, types `LucidaDocusaurusOptions`, `DocusaurusPlugin`, `BrowserConfig`.
