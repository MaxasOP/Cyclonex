# CYCLONEX

Cyclone scenario screening, baseline forecasting, and experimental image analysis.

- Frontend: https://cyclonex.vercel.app
- Backend: https://cyclonex.onrender.com
- API documentation: `/docs`; runtime diagnostics: `/health`, `/validation`, `/api/v3/developer-health`.

## Satellite replay

Open [Analytics](https://cyclonex.vercel.app/app#analytics) and run the paired-image model. The request sends only two images. The reference label and optional separate track comparison are displayed after inference. The model needs a candidate centre and cannot search the basin.

To reproduce the experiment with the project dependencies, run these commands from the repository root.

```sh
python training/collect_scenes.py
python -m training.train_modis
python -m unittest test_modis
```

The collector requests daily [NASA EOSDIS GIBS](https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs) Terra and Aqua MODIS corrected-reflectance true-colour JPEGs. Each crop spans 12 degrees centred on the New Delhi 06 UTC position in the bundled NOAA IBTrACS v04r01 extract. The collector uses one candidate per available storm day and a same-location control 30 days later if the regional extract contains no storm within one day of the control. Controls are proxy negatives. Missing scenes and low coverage can bias the sample. Updated imagery or provider errors can change the usable set.

The CPU model uses ring statistics from the paired daytime images. Logistic models estimate presence and the intensity group (D/DD versus CS or stronger). Ridge regression estimates the next day's 06 UTC wind. Daily composites can include acquisitions later than 06 UTC. This is a retrospective benchmark with variable lead time. Intensity and wind metrics use known positives independently of detection. Only pairs before 2022 from pre-2022 storms enter training. The published test images, predictions, and confusion counts are under frontend/public/modis. The separate best-track model uses storm state and prior motion. Neither experiment establishes operational readiness.

## Implemented behavior

- Scenarios produce a deterministic wind/loading and damage **screening index**. Terrain, exposure and resistance are approximate assumptions, not building-level engineering certification.
- **200 m detail** is available with `grid_resolution_m: 200` for bounded extents. The UI provides a 6 km radius detail run. Wider views automatically use a coarser overview grid, with actual resolution in `risk_grid.metadata.grid_size_m`. Explicit grids above 12,000 cells return HTTP 422.
- The radius of maximum winds defaults to an assumed 25 km and is independent of the displayed area. Cell inspection returns the exact calculation used by the rendered grid.
- Baseline forecasting uses the small bundled reference storm dataset. It is separate from the experimental satellite CNNs. Historical page tracks are schematic reference presets, not a verified hindcast report.
- Satellite analysis accepts base64 PNG/JPEG channels (`infrared`, `water_vapor`, `microwave`, `visible`). Uploaded pixels enter the model input in training channel order. Missing channels use explicitly labelled synthetic scene data. Ordinary images have no radiometric calibration, so no measured Dvorak CI is claimed from an upload.
- CNN checkpoints were trained on synthetic scenes and are **not validated on observed satellite storms**. The API reports `LOADED_EXPERIMENTAL` or `HEURISTIC_FALLBACK` per component. No calibrated confidence is claimed. Satellite lab diagrams are illustrations.
- Buildings use bundled reference footprints or a bounded live Overpass query. Missing footprints are never replaced with invented buildings. Metadata distinguishes cached/unverified footprints, partial live coverage and unavailable providers. Heights and materials may be unknown or inferred.
- Land/ocean screening uses generalized Natural Earth 1:50m polygons. Land-use zones come from OpenStreetMap. A failed zone query returns its availability status or a labelled cached response.
- Shelter inventories are reference data. OSRM computes road-network routes to nearby reference shelters where possible. Live occupancy, flood clearance, safest-route optimization and capacity allocation are **not available**; no route is certified safe.
- GDACS/BBC RSS and IMD source links provide actual headlines. RSS publication dates are retained; unknown dates stay unknown. Legacy demo articles are excluded. Scrape results report individual provider failures.
- Open-Meteo weather returns live data when available, otherwise HTTP 503. It never substitutes synthetic readings.
- Ocean profiles are attempted from HYCOM; failures use `ESTIMATED_CLIMATOLOGY`, with depth/provenance and expiring caches. The fallback is not current telemetry.
- Resilience calculations are scenarios with reference infrastructure. GEE entries are catalogue references, not authenticated observations. Gemini recommendations are optional and correctly fall back to rules after a provider failure. Health labels reflect that result, not the presence of an API key.
- Drone samples require an explicit sample ID and are labelled demonstrations. Actual image uploads are validated and sent to Gemini only when configured; errors never return a canned damage assessment. Telemetry and calibrated failure probabilities are not inferred from images.
- Report export opens browser printing (choose Save as PDF). Reports are scenario drafts, not NDMA-issued, certified or tamper-proof documents. CAP XML uses `Exercise` and `Possible`, escapes text, and dispatches nothing. Financial payouts and countermeasures are simulations.

## Local setup

Python 3.11+ and Node 20.19+:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn main:app --port 8000
```

In `frontend`, run `npm ci` then `npm run dev`. `VITE_API_BASE_URL` can override the backend origin. Production otherwise uses `/api` through the Vercel rewrite to the existing Render backend; development defaults to `http://127.0.0.1:8000`.

```powershell
.\.venv\Scripts\python -m unittest -v test_functionality test_resilience_pipeline
```

Run `npm run build` in `frontend` for TypeScript and production build verification.

## Optional integrations and deployment

Shared administration covers observation and best-track imports, training sample changes, baseline retraining, and adding or deleting news sources. Set `CYCLONEX_ADMIN_TOKEN` to a secret on the backend and send it in the `Authorization: Bearer <token>` header for these operations. Without a token, only direct loopback development requests can modify shared data. Render and Vercel require a configured token for admin requests. Public forecasts, scenarios, and news reading or refreshing remain available.


The core requirements intentionally omit PyTorch to fit the existing Render free service. For experimental CNN inference, install `requirements-ml.txt` on a machine with sufficient memory. The core service transparently uses heuristics when torch is absent. Loading checkpoints does not establish scientific validity.

Configure `GEMINI_API_KEY` on the backend for actual image reviews and text recommendations; `GEMINI_MODEL` defaults to `gemini-2.5-flash`. `OSRM_BASE_URL` can point to a dedicated routing provider. `HYCOM_ERDDAP_URL` can override the ocean dataset endpoint. Never commit credentials.

Both deployments are linked to the repository. Render builds `pip install -r requirements.txt` and runs `uvicorn main:app --host 0.0.0.0 --port $PORT`. Vercel builds the `frontend` directory. `frontend/vercel.json` supplies the API rewrite.

Without Supabase configuration, SQLite stores local scenarios and news. Production uses Supabase Postgres for these records. Map caches remain local. Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and CYCLONEX_STORAGE_TOKEN together on the backend only. Apply database/001_storage.sql to a new database and insert the SHA-256 hex digest of the random server token into cyclonex_private.credentials. Import the desired news sources before enabling the worker. Automatic refresh runs at startup and every 30 minutes while the backend is awake.

Archived land-use ways in config/zones-*.json.gz are partial extracts from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL, queried via Overpass. Each file includes its source timestamp.

The older presentation/design documents describe proposed capabilities. This README and runtime provenance describe the implementation; those documents are not evidence of deployed feature completeness.
