# Hired on Cloudflare Containers

A Worker and one container running the published Hired image. It needs Cloudflare's Workers
Paid plan, and a Postgres from somewhere else: set its connection string as `DATABASE_URL`.
Awake all the time, which is the default, it costs about $12 a month at Cloudflare's rates.
