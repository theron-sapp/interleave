export async function readResult(request: () => Promise<string>) {
  return await request();
}
