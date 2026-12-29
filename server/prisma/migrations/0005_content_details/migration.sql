-- Fields only /movie/:id and /tv/:id return. NULL means the row came from a list endpoint.
ALTER TABLE "content_cache" ADD COLUMN "details" JSONB;
