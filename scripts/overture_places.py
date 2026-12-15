#!/usr/bin/env python3
"""Bounded Overture Maps Places connector for the local worker.

Reads one JSON request from stdin and writes one JSON response to stdout.
No personal contact data is selected, no worldwide download is performed and
all query values are validated and bound as parameters.

Request:
  {"bbox": {"minLon":77.28,"minLat":28.50,"maxLon":77.50,"maxLat":28.66},
   "country": "IN", "locality": "Noida", "categories": ["software_development"],
   "maxResults": 20, "release": "2026-11-18.0", "timeoutMs": 90000}

Response: {"ok": true, "records": [...], "meta": {...}} or
          {"ok": false, "error": {"code": "...", "message": "..."}}
"""
import json
import re
import sys
import time

MAX_RESULTS = 20
MAX_CATEGORIES = 10
MAX_SPAN_DEGREES = 2.0
RELEASE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}\.\d+$")
COUNTRY_RE = re.compile(r"^[A-Z]{2}$")
SAFE_CATEGORY_RE = re.compile(r"^[a-z0-9_ &/-]{1,80}$")


def fail(code, message):
    print(json.dumps({"ok": False, "error": {"code": code, "message": message}}))
    sys.exit(0)


def number(value, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        fail("INVALID_INPUT", f"{name} must be a number")
    return float(value)


def validate(request):
    if not isinstance(request, dict):
        fail("INVALID_INPUT", "The request must be a JSON object")
    bbox = request.get("bbox")
    if not isinstance(bbox, dict):
        fail("INVALID_INPUT", "bbox is required")
    min_lon = number(bbox.get("minLon"), "bbox.minLon")
    max_lon = number(bbox.get("maxLon"), "bbox.maxLon")
    min_lat = number(bbox.get("minLat"), "bbox.minLat")
    max_lat = number(bbox.get("maxLat"), "bbox.maxLat")
    if not (-180 <= min_lon < max_lon <= 180) or not (-90 <= min_lat < max_lat <= 90):
        fail("INVALID_INPUT", "bbox must be an ordered box within world bounds")
    if max_lon - min_lon > MAX_SPAN_DEGREES or max_lat - min_lat > MAX_SPAN_DEGREES:
        fail("BBOX_TOO_LARGE", f"bbox span must not exceed {MAX_SPAN_DEGREES} degrees")
    country = str(request.get("country") or "").strip().upper()
    if country and not COUNTRY_RE.match(country):
        fail("INVALID_INPUT", "country must be a two-letter ISO code")
    locality = str(request.get("locality") or "").strip()[:100]
    categories = request.get("categories") or []
    if not isinstance(categories, list) or len(categories) > MAX_CATEGORIES:
        fail("INVALID_INPUT", f"categories must be a list of at most {MAX_CATEGORIES}")
    clean_categories = []
    for category in categories:
        text = str(category).strip()
        if not SAFE_CATEGORY_RE.match(text):
            fail("INVALID_INPUT", "Each category must be 1-80 safe lowercase characters")
        clean_categories.append(text)
    max_results = request.get("maxResults", MAX_RESULTS)
    if isinstance(max_results, bool) or not isinstance(max_results, int) or not 1 <= max_results <= MAX_RESULTS:
        fail("INVALID_INPUT", f"maxResults must be an integer between 1 and {MAX_RESULTS}")
    release = str(request.get("release") or "").strip()
    if not RELEASE_RE.match(release):
        fail("INVALID_INPUT", "release must look like YYYY-MM-DD.N")
    timeout_ms = request.get("timeoutMs", 90000)
    if isinstance(timeout_ms, bool) or not isinstance(timeout_ms, int) or not 5000 <= timeout_ms <= 120000:
        fail("INVALID_INPUT", "timeoutMs must be between 5000 and 120000")
    return {
        "bbox": {"minLon": min_lon, "minLat": min_lat, "maxLon": max_lon, "maxLat": max_lat},
        "country": country,
        "locality": locality,
        "categories": clean_categories,
        "maxResults": max_results,
        "release": release,
        "timeoutMs": timeout_ms,
    }


def main():
    raw = sys.stdin.read(1_000_000)
    try:
        request = json.loads(raw or "{}")
    except json.JSONDecodeError:
        fail("INVALID_JSON", "The request is not valid JSON")
    params = validate(request)
    if "--validate" in sys.argv:
        print(json.dumps({"ok": True, "mode": "validate", "params": params}))
        return

    try:
        import duckdb
    except ImportError:
        fail("DUCKDB_MISSING", "duckdb is not installed for this Python runtime")

    path = (
        "s3://overturemaps-us-west-2/release/"
        f"{params['release']}/theme=places/type=place/*.parquet"
    )
    box = params["bbox"]
    where = [
        "bbox.xmin <= ?", "bbox.xmax >= ?", "bbox.ymin <= ?", "bbox.ymax >= ?",
        "names.primary IS NOT NULL",
    ]
    values = [box["maxLon"], box["minLon"], box["maxLat"], box["minLat"]]
    if params["country"]:
        where.append("upper(addresses[1].country) = ?")
        values.append(params["country"])
    if params["locality"]:
        where.append("addresses[1].locality ILIKE ?")
        values.append(f"%{params['locality']}%")
    if params["categories"]:
        where.append(f"taxonomy.primary IN ({', '.join(['?'] * len(params['categories']))})")
        values.extend(params["categories"])
    query = f"""
        SELECT
          id,
          names.primary AS name,
          taxonomy.primary AS category,
          basic_category,
          confidence,
          websites,
          addresses[1].country AS country,
          addresses[1].locality AS locality,
          addresses[1].region AS region,
          sources[1].dataset AS source_dataset,
          sources[1].license AS source_license,
          sources[1].provider AS source_provider,
          round((bbox.xmin + bbox.xmax) / 2, 5) AS lon,
          round((bbox.ymin + bbox.ymax) / 2, 5) AS lat
        FROM read_parquet('{path}', hive_partitioning = 0)
        WHERE {' AND '.join(where)}
        LIMIT {params['maxResults']}
    """
    started = time.time()
    try:
        con = duckdb.connect()
        con.execute("SET threads=2")
        con.execute("SET memory_limit='1GB'")
        con.execute("SET s3_region='us-west-2'")
        con.execute("INSTALL httpfs; LOAD httpfs;")
        rows = con.execute(query, values).fetchall()
        columns = [column[0] for column in con.description]
    except Exception as error:  # noqa: BLE001 - report structured failure
        fail("QUERY_FAILED", str(error)[:300])
    records = []
    for row in rows:
        record = dict(zip(columns, row))
        records.append(
            {
                "sourceRecordId": record["id"],
                "name": record["name"],
                "category": record["category"],
                "basicCategory": record["basic_category"],
                "website": (record["websites"] or [None])[0],
                "country": record["country"],
                "locality": record["locality"],
                "region": record["region"],
                "coordinates": {"lon": record["lon"], "lat": record["lat"]},
                "confidence": record["confidence"],
                "provenance": {
                    "dataset": record["source_dataset"],
                    "provider": record["source_provider"],
                    "license": record["source_license"],
                },
                "datasetRelease": params["release"],
                "attribution": "Overture Maps Foundation - Places (open data; upstream providers Meta, Microsoft)",
            }
        )
    print(
        json.dumps(
            {
                "ok": True,
                "records": records,
                "meta": {
                    "release": params["release"],
                    "count": len(records),
                    "bbox": box,
                    "country": params["country"],
                    "locality": params["locality"],
                    "categories": params["categories"],
                    "maxResults": params["maxResults"],
                    "queryMs": int((time.time() - started) * 1000),
                    "attribution": "Overture Maps Foundation - Places",
                },
            }
        )
    )


if __name__ == "__main__":
    main()
