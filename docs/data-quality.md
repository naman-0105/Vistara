# Data quality and methodology

The original file is not rewritten. Every JSON array item gets a database row with its source index and serialized original value. Exact duplicates are marked on later occurrences and omitted from all usage aggregations. Quality issues link back to those stored records.

Missing p95 is stored as SQL `NULL`; averages ignore null values. Negative costs are retained but excluded from valid spend. Service names are case-sensitive. If names differ only by capitalization, both identities are held as unverified and flagged for review. They are preserved but excluded from recognized-service summaries.

For rates, Vistara divides summed errors by summed requests; it does not average row percentages. Daily latency is an average of regional p95 measurements, not a mathematically pooled p95. A missing row/date is not interpreted as zero usage. The alert comparison uses prior available daily aggregates and current available aggregates, and does not produce a percent change against a zero baseline.
