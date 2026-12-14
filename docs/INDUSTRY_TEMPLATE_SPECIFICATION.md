# Industry templates

| Canonical code | Example buying signal | Evidence field |
|---|---|---|
| softwareit | implementation partner | Integration requirements |
| realestate | commercial space | Property type |
| retailwholesale | bulk order | Order volume |
| education | training request | Training format |
| healthcare | facility procurement | Equipment category |
| travelhospitality | corporate travel | Travel dates |
| financeinsurance | business insurance | Business service |
| professionalservices | consultancy proposal | Scope of work |
| manufacturingb2b | request for quotation | Specification |
| custom | request for proposal | Requirement category |

Each default supplies independent arrays for signals, negatives, fields, eligible evidence kinds, search modes and weighting. Distributors apply by default to trade, manufacturing and custom. Supplier entries are excluded by default for real estate, education and finance. Administrators can change these choices. Real estate emphasizes location. Other defaults use 25/25/15/10/5/10/5/5 in the order specified in [execution details](DISCOVERY_ENGINE_LLD.md). Custom weights must add to 100.

The admin editor validates enablement, minimum score, exact match, explicit intent, sources and modes. Fields are optional text. No medical, personal or regulated client data is required. Current template version is the optimistic concurrency check. A conflicting save requires reload. Initialization never replaces existing rows.
