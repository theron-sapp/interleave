export async function within<T>(work: Promise<T>, seconds: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Render exceeded " + seconds + " seconds")), seconds * 1000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}
