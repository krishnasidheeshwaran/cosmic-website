# Vendored rendering dependencies

Three.js r180 (npm version0.180.0), pinned for reproducibility.
Source: https://github.com/mrdoob/three.js/tree/r180

- build/three.module.js
- build/three.core.js
- examples/jsm/controls/OrbitControls.js
- LICENSE (MIT, retained alongside code)

OrbitControls has one import rewritten from `three` to `./three.module.js`
for offline local serving. No network/CDN requests are needed by the viewer.
This version pin is a reproducibility choice, not a claim of latest version.
