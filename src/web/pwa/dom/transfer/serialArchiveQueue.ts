// Keep one archive job in flight. A failed job rejects its caller but still releases the queue.
export function createSerialArchiveQueue() {
  let tail = Promise.resolve();
  const release = () => undefined;

  return function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = tail.then(job);
    tail = result.then(release, release);
    return result;
  };
}
