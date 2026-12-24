# Ghana's service areas

`ghana_areas.geojson` is what `python manage.py seed_service_areas` adds: the 16 regions, and 41 towns
(every regional capital, and every other town with 40,000 people or more).

## Where the borders come from

"Ghana - Subnational Administrative Boundaries" (COD-AB), published by OCHA and FAO on the
Humanitarian Data Exchange: https://data.humdata.org/dataset/cod-ab-gha (version of 18 December 2026).
Licence: Creative Commons Attribution 3.0 IGO, https://creativecommons.org/licenses/by/3.0/igo/.
It allows commercial use as long as this credit and the list of changes below stay with the file.

Which towns have 40,000 people or more, and where the round ones have their centre: GeoNames,
https://www.geonames.org, CC BY 4.0. Left out: Jirapa, Japekrom and Twifo Praso, because the number
there is about that of their whole district, and Buduburam, next to Kasoa.

## What was changed

- A region is the source's region. "Northern East" is called North East here.
- A town is the district it sits in, or several joined together. Each town lists them under `districts`,
  by their name in the source. Detached pieces are left out (Kasoa: the coast around Senya Beraku).
- Where a town's district is over 1,000 km2, most of it farmland, the area is a circle of 10 km around
  the town instead. These have `radius_km`.
- Borders are simplified: up to about 350 m off for regions and 150 m for towns.
- Along the coast, areas reach 2 km into the sea, so beaches and harbours are inside.

The source has 260 districts. Guan, split off in 2021, is still part of Hohoe in it, so the North of
Hohoe counts to Volta here and not to Oti.
