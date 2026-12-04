# Data Sources & Licenses

All bundled reference datasets and external data sources used by **TravelMate AI** are public-domain or permissively licensed and require zero paid API keys.

## Scheduled Commercial Airports Dataset (`src/lib/planner/data/airports.json`)

- **Source**: [OurAirports](https://ourairports.com/data/) (`airports.csv`)
- **License**: **Public Domain** (CC0 / Public Domain Dedication per OurAirports data policy)
- **Trimming & Processing**: Filtered offline during development to `large_airport` and `medium_airport` entries where `scheduled_service = "yes"` and a valid 3-letter `iata_code` is assigned (`3,245` airports, ~`363 KB`), keeping only `{ iata, name, city, country, lat, lng }`. Used strictly for offline nearest-airport catchment lookup, great-circle distance, and Google Flights deep-link URLs; airfares and durations are planning estimates only.

## Live Free Services & Fallback Datasets

- **Weather**: [Open-Meteo](https://open-meteo.com/) Forecast & Historical Weather API (CC BY 4.0)
- **Exchange Rates**: [Frankfurter API](https://www.frankfurter.app/) (European Central Bank daily reference rates, MIT / open)
- **Geocoding & Map Tiles**: [OpenStreetMap](https://www.openstreetmap.org/copyright) Nominatim & Leaflet tile layers (ODbL)
