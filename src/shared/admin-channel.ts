/**
 * Shared helpers for admin HTTP channels.
 *
 * Centralizes actor extraction from the `x-agency-actor` header, JSON body
 * parsing + Zod validation, JSON response construction, and the mapping from
 * Agency domain errors to HTTP status codes. Keeps each admin channel file a
 * thin route adapter over its underlying manager/store.
 */

import { z } from "zod"
import { ConflictError, NotFoundError, UnauthorizedActionError, ValidationError } from "./errors.js"

const ACTOR_HEADER = "x-agency-actor"

/**
 * Extract the actor from the admin request header.
 *
 * The `x-agency-actor` header carries the Slack user id of the caller. A
 * missing header is an auth failure, not a malformed request, because the
 * caller has not identified themselves.
 */
export function getAdminActor(req: Request): string {
  const actor = req.headers.get(ACTOR_HEADER)
  if (!actor || actor.length === 0) {
    throw new UnauthorizedActionError("unknown", "admin.channel")
  }
  return actor
}

/**
 * Parse and validate a JSON request body with Zod.
 *
 * Throws {@link ValidationError} for invalid JSON or schema failures so the
 * route wrapper can map it to a `400 Bad Request`.
 */
export async function parseJsonBody<T>(req: Request, schema: z.ZodSchema<T>): Promise<T> {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    throw new ValidationError("body", "invalid JSON")
  }

  try {
    return schema.parse(raw)
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      throw new ValidationError("body", issues.join("; "))
    }
    throw error
  }
}

/** Build a JSON {@link Response} with an optional status code. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

/**
 * Map a caught error to the appropriate admin HTTP response.
 *
 * Agency domain errors become semantic status codes; unexpected errors are
 * logged and returned as `500 Internal Server Error` without leaking details.
 */
export function mapAdminError(error: unknown): Response {
  if (error instanceof UnauthorizedActionError) {
    return jsonResponse({ error: "Forbidden" }, 403)
  }
  if (error instanceof NotFoundError) {
    return jsonResponse({ error: error.message }, 404)
  }
  if (error instanceof ConflictError) {
    return jsonResponse({ error: error.message }, 409)
  }
  if (error instanceof ValidationError || error instanceof z.ZodError) {
    const message =
      error instanceof z.ZodError
        ? error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
        : error.message
    return jsonResponse({ error: message }, 400)
  }

  console.error("Admin channel: unexpected error", error)
  return jsonResponse({ error: "Internal server error" }, 500)
}

/**
 * Require a path parameter to be present.
 *
 * `eve/channels` populates `args.params` for matching route segments, but the
 * type is `string | undefined`. Missing parameters are a routing mismatch and
 * should normally not happen; return a 400 if they do.
 */
export function requireParam(params: Readonly<Record<string, string>>, name: string): string {
  const value = params[name]
  if (value === undefined || value.length === 0) {
    throw new ValidationError(name, "missing path parameter")
  }
  return value
}

/**
 * Wrap an admin route handler with actor extraction and error mapping.
 *
 * The supplied `run` function receives the validated actor and returns a
 * {@link Response}. Any thrown error is caught and translated by
 * {@link mapAdminError}.
 */
export async function handleAdminRoute(
  req: Request,
  run: (actor: string) => Promise<Response>,
): Promise<Response> {
  try {
    const actor = getAdminActor(req)
    return await run(actor)
  } catch (error) {
    return mapAdminError(error)
  }
}
