/**
 * The first sign-in as a link: `/login#signin:<email>:<password>`.
 *
 * Only ever made for a password the instance generated, which stops working
 * the moment it is used. install.sh and docker/manage.ps1 build the same link
 * from the log, so a change here has to be made there too.
 */
export function signInLink(baseUrl: string, email: string, password: string) {
  return `${baseUrl.replace(/\/$/, "")}/login#signin:${encodeURIComponent(email)}:${encodeURIComponent(password)}`;
}

export function readSignInHash(hash: string): { email: string; password: string } | null {
  const match = /^#signin:([^:]+):([^:]+)$/.exec(hash);
  if (!match) return null;
  try {
    return { email: decodeURIComponent(match[1]), password: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}
