---
title: Website request and usage logs
description: What the website logs about requests and usage, how to turn usage capture on, and how clients identify themselves
---

The website writes JSON log lines to stdout. If your cluster ships container logs to Loki (or another log store), you can query them there.

## Request log

The website writes one line per server-rendered page or API call, after the response body has been sent:

```json
{
  "type": "request",
  "instance": "RequestLog",
  "level": "info",
  "method": "GET",
  "route": "/[organism]/search",
  "path": "/mpox/search",
  "query": "geoLocCountry=Kenya",
  "organism": "mpox",
  "status": 200,
  "durationMs": 412,
  "headersMs": 95,
  "requestId": "…",
  "username": "…",
  "loggedIn": true,
  "client": "browser",
  "loculusClient": null,
  "userAgent": "…",
  "referrer": "…",
  "traceId": "…"
}
```

- The response carries the request id as `X-Request-Id`. When a user reports an error, ask them for it.
- If a request takes 3 s or longer, its line is logged at `warn` level with `"slow":true`. Responses with status 5xx are logged at `error` level.
- Credentials in the query string (`code`, `state` and token parameters of the login callback) are replaced by `***`.

## Usage capture

Set `website.websiteConfig.enableUsageEvents: true` to turn it on. It is off by default.

When it is on, the browser loads the [Grafana Faro](https://grafana.com/oss/faro/) web SDK and sends what it captures to the website's own `/api/usage` endpoint. Nothing is sent to third parties. The endpoint writes each item as a `"type":"usage"` log line with the session id, page, browser and logged-in user. The `kind` field says which item it is:

| `kind`        | What                                                                                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event`       | Page views and navigation, sessions, clicks on any interactive element (`click`), user actions on `data-testid` elements, and search and download events: `search`, `search_ready`, `search_error`, `download` |
| `console`     | `console.warn` and `console.error` in the browser                                                                                                                                                              |
| `exception`   | Uncaught errors and unhandled promise rejections, with stack trace                                                                                                                                             |
| `measurement` | Core Web Vitals and page and resource timing                                                                                                                                                                   |
| `span`        | OpenTelemetry traces of the browser's fetch and XHR calls, including its LAPIS queries                                                                                                                         |

Example LogQL queries:

```logql
# downloads per data type, last 7 days
sum by (attributes_dataType) (count_over_time({container="website"} | json | type="usage" | event="download" [7d]))

# median time until search results show
quantile_over_time(0.5, {container="website"} | json | event="search_ready" | unwrap attributes_msSinceNavigation [1d]) by (attributes_organism)
```

## Client identification

Automated clients identify themselves, so that logs can tell them apart from people. The convention:

- Send the header `X-Loculus-Client: <name>/<version>`, for example `playwright/3f2c1ab`, `loadtest/1`, `preprocessing-nextclade/1.2.0` or `loculus-cli/0.5.0`.
- Also append `(loculus-client: <name>/<version>)` to the User-Agent. Then proxies, Keycloak and LAPIS logs show the client too.

A browser should only change its User-Agent. A custom header would make every cross-origin request to LAPIS and the backend need a CORS preflight.

The website reads the header first and falls back to the User-Agent. It records the client as `loculusClient` and sets `client` to `automation`.

The website's own server-side calls send `website-ssr/<version>`. The integration tests send `playwright/<git sha>`.
