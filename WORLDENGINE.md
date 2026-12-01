# World engine preview

Direct route /worldengine is omitted from navigation and marked noindex. An unlisted URL remains publicly accessible.

This first implementation uses the current 180-second inferred replay and matching CARLA trajectory records. Both panes currently use infrastructure wireframes and generic actor meshes. A textured CARLA geometry export and ten-minute inferred replay are still required before external release.

SMTP configuration in Vercel:
- SMTP_HOST
- SMTP_PORT (587 by default)
- SMTP_SECURE (true for implicit TLS, usually port 465; false uses required STARTTLS)
- SMTP_USER
- SMTP_PASSWORD
- SMTP_FROM (a verified sender address)

Recipient is fixed to alerts@cosmicperception.com. The page sends one request on load. Browser execution and successful delivery are required. The handler reports delivery failures with HTTP 502 and missing configuration with 503. Vercel geolocation headers provide approximate location when present. Visitor local time is calculated using server time and the browser-reported timezone. A short analytics notice is displayed.

The existing DATABASE_URL is required for a durable per-IP limit of 20 notification attempts per minute. Delivery deduplication and retry handling remain pending. Validate an actual email with configured credentials. SMTP credentials must remain server environment variables.

Assets are self-contained under dist/assets/worldengine and can be served by Vercel. EC2 is only needed to prepare exports. Infrastructure JSON coordinates are rounded to centimetres to reduce download size. Further binary packing, chunked trajectories and geometry simplification are pending.

The RF data and reference data are separate files. Reference actor positions only feed the left renderer. Both panes use a shared source frame index. Generic RF orientation is derived from causal motion history.
