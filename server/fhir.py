"""Map FHIR Patient resources onto EIR patient fields."""


class BadFhir(ValueError):
    pass


GENDERS = {"female": "F", "male": "M", "other": "X"}


def patient_resources(document):
    if isinstance(document, dict):
        if document.get("resourceType") == "Patient":
            return [document]
        if document.get("resourceType") == "Bundle":
            entries = document.get("entry") or []
            found = [e.get("resource") for e in entries if isinstance(e, dict)]
            found = [r for r in found if isinstance(r, dict) and r.get("resourceType") == "Patient"]
            if found:
                return found
    raise BadFhir("the file needs to be a FHIR Patient, or a Bundle that contains patients")


def first_dict(value):
    return next((item for item in value if isinstance(item, dict)), {}) if isinstance(value, list) else {}


def patient_fields(resource):
    names = resource.get("name") if isinstance(resource.get("name"), list) else []
    name = next((n for n in names if isinstance(n, dict) and n.get("use") == "official"), first_dict(names))
    text = name.get("text")
    if not text:
        given = name.get("given") if isinstance(name.get("given"), list) else []
        text = " ".join(str(part) for part in [*given, name.get("family", "")] if part)

    identifiers = resource.get("identifier") if isinstance(resource.get("identifier"), list) else []
    identifiers = [i for i in identifiers if isinstance(i, dict) and i.get("value")]
    record_number = next(
        (i for i in identifiers if any(c.get("code") == "MR" for c in (i.get("type") or {}).get("coding", []))),
        identifiers[0] if identifiers else None,
    )

    year = str(resource.get("birthDate", ""))[:4]
    return {
        "name": str(text).strip(),
        "mrn": str(record_number["value"])[:40] if record_number else None,
        "birthYear": int(year) if year.isdigit() else None,
        "sex": GENDERS.get(resource.get("gender")),
    }
