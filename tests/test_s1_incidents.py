from fastapi.testclient import TestClient

from backend.app.main import app


def test_s1_incident_catalog_uses_the_workbook_and_grid_references():
    with TestClient(app) as client:
        response = client.get("/api/workspace/scenarios/SYN-2027-S1/incidents")
        assert client.get("/api/workspace/scenarios/SYN-2027-S2/incidents").status_code == 404

    catalog = response.raise_for_status().json()
    assert catalog["scenario_id"] == "SYN-2027-S1"
    incidents = {incident["title"]: incident for incident in catalog["incidents"]}
    assert len(incidents) == 9
    assert "CCP - System Overview" not in incidents

    bastogne = incidents["SUD Bastogne 220 kV"]
    assert bastogne["id"] == "sud-bastogne-220-kv"
    assert bastogne["asset_ids"] == ["station:328"]
    assert bastogne["phases"][0]["at"] == "2027-01-19T14:25:00+00:00"
    assert any(
        phase["at"] == "2027-01-19T17:20:00+00:00"
        and phase["source"]["locator"] == "'SUD Bastogne 220 kV'!10:10"
        for phase in bastogne["phases"]
    )
    assert bastogne["solved_at"] is None

    kempen = incidents["Kempen 150.157-158"]
    assert kempen["asset_ids"] == ["circuit:389-411", "circuit:389-411-2", "station:411"]
    assert [phase["at"] for phase in kempen["phases"] if phase["status"] == "closed"] == [
        "2027-01-19T17:52:00+00:00",
        "2027-01-19T18:05:00+00:00",
        "2027-01-19T18:10:00+00:00",
    ]
    assert kempen["solved_at"] == "2027-01-19T18:10:00+00:00"
    assert incidents["EMS back-up"]["asset_ids"] == []
