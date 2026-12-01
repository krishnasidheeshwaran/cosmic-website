# World Engine browser export

The /worldengine route now serves a self-contained browser replay. CARLA geometry is shown on the left and the existing RF pencil view on the right. Both panes share the source frame index and camera position, orientation and orbit target. Reference actors are confined to the left renderer. The RF pane consumes the saved inferred state.

## Current presentation

The replay covers 180 seconds, corresponding to the current experimental inference export. Ten-minute raw recordings exist, but a ten-minute inference stream still needs preparation. Actor meshes are representative. Teal circles identify reference actors and blue circles identify RF tracks. Actor orientation on the RF side is inferred causally from position history.

The left scene contains 453 shared meshes, 89 selected colour textures and approximately 4.68 million instanced triangles. It uses the source infrastructure allowlist and excludes 11 baked-instance geometry entries from the source plan. Unreal material graphs, lighting, reflections, foliage animation and post-processing are approximated. Of 585 material sections, 369 have no resolved colour texture and use a neutral material. This is a browser rendering of CARLA assets, with visible differences from the native CARLA camera.

## Delivery and checks

Versioned assets are under dist/assets/worldengine/city-v1. Mesh positions are quantized per section to 16-bit values and decoded before rendering; normals use normalized 8-bit storage. Geometry is gzip compressed and textures are WebP at up to 1024 pixels. The city package is about 38 MB, compared with 236 MB before packing. Compressed RF, reference and wireframe data add about 2.7 MB.

The browser loads eight mesh assets concurrently, reuses geometry with instancing and caps pixel ratio at 1.5. All rendering and replay are local to the visitor's browser after download. EC2 supplies no runtime camera or RF endpoint.

Local Chrome checks passed at desktop and mobile viewport sizes, with both camera panes responding to a drag in the right pane, no JavaScript or HTTP errors, and no horizontal overflow. Full local loading took approximately 6.5–6.7 seconds. These timings use a local server and desktop hardware, including the mobile viewport test; internet and physical mobile-device performance remain unmeasured.

## Export pipeline

tools/export-browser-scene-unreal.py reads existing Unreal assets through the editor Python API, exporting geometry sections, UVs and supported Texture2D parameters. It can resume exported assets. tools/pack-browser-scene.py converts these outputs to the browser package.

Raw export is on cosmic-compute at /home/ubuntu/cosmic-data/FSD/browser-scene-v1. The packed-small directory contains the packaged files. Original source assets are preserved. Exported CARLA content is attributed under CC BY 4.0 in dist/assets/worldengine/CARLA-ASSETS.txt.

## SMTP

Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in Vercel. Port 465 uses SMTP_SECURE=true. Port 587 uses SMTP_SECURE=false with required STARTTLS. The existing DATABASE_URL provides a durable limit of 20 notification attempts per IP per minute.

Alerts go to alerts@cosmicperception.com and include server time in UTC and IST, local time calculated using the browser timezone, approximate Vercel network location, browser, device estimate, viewport and referrer origin. Delivery requires successful browser execution, the API and SMTP. Delivery deduplication and retries remain pending. The page displays a brief visitor analytics notice.

The route is absent from the menu and marked noindex. Its direct URL remains publicly accessible.
