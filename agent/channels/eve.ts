import { extractBearerToken, localDev, UnauthenticatedError } from "eve/channels/auth"
import { eveChannel } from "eve/channels/eve"

function bearerTokenAuth() {
  return async (request: Request) => {
    const token = process.env["EVE_API_TOKEN"]
    if (!token) {
      return null
    }

    const header = request.headers.get("authorization")
    const bearer = extractBearerToken(header)
    if (bearer !== token) {
      throw new UnauthenticatedError({ message: "Invalid or missing bearer token" })
    }

    return {
      principalType: "service" as const,
      principalId: "eve-internal",
      authenticator: "bearer-token",
      subject: "eve-internal",
      issuer: "agency",
      attributes: {},
    }
  }
}

export default eveChannel({
  auth: [localDev(), bearerTokenAuth()],
})
