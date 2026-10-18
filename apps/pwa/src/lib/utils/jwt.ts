export type DecodedUser = {
  id: string | null;
  username: string;
  role: string;
  created_at: number;
};

export function decodeUserFromToken(token: string): DecodedUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const payloadDecoded = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(payloadDecoded);
    if (!payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }

    return {
      id: payload.id,
      username: payload.username,
      role: payload.role,
      created_at: payload.created_at || 0,
    };
  } catch {
    return null;
  }
}
