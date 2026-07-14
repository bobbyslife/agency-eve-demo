# Store embeddings in Postgres with pgvector

Agency will store Client Memory and Past Quote embeddings in Postgres using pgvector for the first version. Keeping structured Request, Brief, Quote, Service, permission, and embedding records in one transactional database is simpler and safer than introducing a separate vector database before retrieval scale requires it.
