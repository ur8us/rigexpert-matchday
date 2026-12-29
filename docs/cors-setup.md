# Enable direct firmware downloads

This change must be made by an administrator of RigExpert's Cloudflare zone or
web server. It cannot be made in MATCHDAY's GitHub Pages settings.

For responses under `https://rigexpert.com/files/firmware/match/`, including
`latest/` and `old/`, set exactly one response header:

```http
Access-Control-Allow-Origin: https://ur8us.github.io
```

The allowed origin has no project path or trailing slash. Scope the rule to the
firmware directory; do not enable CORS across the whole website. This permits
browser code on that origin to read the public firmware responses. It does not
provide or replace device permissions.

## Cloudflare

The observed firmware responses pass through Cloudflare. If the domain's
administrator manages that zone, a Response Header Transform Rule can add the
header at the edge without editing origin-server configuration.

1. Select the `rigexpert.com` zone, then **Rules → Overview → Create rule →
   Response Header Transform Rule**.
2. Match host `rigexpert.com` and URI path starting with
   `/files/firmware/match/`. The equivalent expression is:

   ```text
   (http.host eq "rigexpert.com" and starts_with(http.request.uri.path, "/files/firmware/match/"))
   ```

3. Use **Set static** for response header `Access-Control-Allow-Origin`, with
   value `https://ur8us.github.io`. Use Set rather than Add to avoid duplicates.
4. Deploy the rule and verify the externally served response.

See Cloudflare's [dashboard instructions](https://developers.cloudflare.com/rules/transform/response-header-modification/create-dashboard/)
and [response-header behavior](https://developers.cloudflare.com/rules/transform/response-header-modification/).

## Origin-server alternatives

Use one configuration approach. These examples do not assume which origin
server RigExpert runs.

For **Apache**, add this to configuration scoped to the firmware MATCH directory,
using `mod_headers`. A `.htaccess` file in that directory works only if the server
allows the relevant overrides:

```apache
Header onsuccess unset Access-Control-Allow-Origin
Header always set Access-Control-Allow-Origin "https://ur8us.github.io"
```

For **Nginx**, add this to the existing configuration serving that directory:

```nginx
add_header Access-Control-Allow-Origin "https://ur8us.github.io" always;
```

Preserve existing routing and headers. Nginx `add_header` inheritance depends on
configuration scope and version; adding a directive in a nested location can
stop inheritance of existing headers. Validate the server configuration before
reloading it. If cached responses retain old origin headers, invalidate the
affected firmware URLs at the CDN and verify again.

References: [Apache mod_headers](https://httpd.apache.org/docs/2.4/mod/mod_headers.html),
[Nginx headers module](https://nginx.org/en/docs/http/ngx_http_headers_module.html).

## Verify

Use a GET, not just HEAD, against an actual firmware package:

```sh
curl --fail --silent --show-error --dump-header - --output /dev/null \
  -H 'Origin: https://ur8us.github.io' \
  'https://rigexpert.com/files/firmware/match/rev_1/latest/fw_Match_ver.1.15.bin'
```

Expect HTTP 200 and exactly one `Access-Control-Allow-Origin` header with the
value above. Repeat for an archived package. If the latest filename changes, use
the current URL from the verified release manifest.

Then reload MATCHDAY and review an eligible update or earlier version. It should
show **Verified official MATCH … firmware** without a file picker. Reviewing and
downloading do not start a flash. A 403, login page, interactive challenge or
redirect must be resolved separately; adding CORS does not turn it into firmware.

MATCHDAY sends a credential-free GET without custom request headers. Its current
fetch does not need `Access-Control-Allow-Credentials`, extra allowed headers or
an OPTIONS handler. `no-cors` would produce an unreadable response and cannot fix
this. See [MDN's fetch/CORS guide](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch#making_cross-origin_requests).
