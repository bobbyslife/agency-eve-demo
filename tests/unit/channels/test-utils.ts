import type { ChannelDefinition } from "eve/channels"

export function createMockRequest(
  method: string,
  path: string,
  options: { headers?: Record<string, string>; body?: unknown } = {},
): Request {
  const init: RequestInit = { method }
  if (options.headers !== undefined) {
    init.headers = options.headers
  }
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body)
  }
  return new Request(`http://localhost${path}`, init)
}

export type RouteHandler = (
  req: Request,
  args: { params: Record<string, string> },
) => Promise<Response>

export async function dispatch(
  route: {
    method: string
    path: string
    handler: RouteHandler
  },
  req: Request,
): Promise<Response> {
  const url = new URL(req.url)
  const match = url.pathname.match(pathToRegex(route.path))
  if (!match || route.method !== req.method) {
    return new Response("Not Found", { status: 404 })
  }
  const params: Record<string, string> = {}
  const keys = route.path.match(/:([^/]+)/g)
  if (keys) {
    const values = match.slice(1)
    keys.forEach((key, i) => {
      params[key.slice(1)] = values[i] ?? ""
    })
  }
  return route.handler(req, { params })
}

export function pathToRegex(path: string): RegExp {
  const escaped = path.replace(/:([^/]+)/g, "([^/]+)").replace(/\//g, "\\/")
  return new RegExp(`^${escaped}$`)
}

export function findRoute(
  channel: ChannelDefinition,
  method: string,
  path: string,
): {
  method: string
  path: string
  handler: RouteHandler
} {
  const typedChannel = channel as unknown as {
    routes: Array<{ method: string; path: string; handler: unknown }>
  }
  const route = typedChannel.routes.find(
    (r) => r.method === method && pathToRegex(r.path).test(path),
  )
  if (!route) throw new Error(`Route not found: ${method} ${path}`)
  return route as { method: string; path: string; handler: RouteHandler }
}
