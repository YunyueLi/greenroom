/** 工具批次的确定性调度器。
 *
 * - 相邻的独立读取有限并行；
 * - 写入与交互边界严格顺序执行；
 * - 结果始终落回原始下标，不能按完成先后重排用户可见步骤。
 */
export interface ToolEffectJob<T> {
  effect: "read" | "write";
  /** 同一资源键不能进入同一并发批次。写入仍全部顺序执行。 */
  conflictKey: string;
  barrier?: boolean;
  run: () => Promise<T>;
}

export async function runToolEffectSchedule<T>(
  jobs: ToolEffectJob<T>[],
  opts: {
    readConcurrency?: number;
    shouldStop?: (result: T) => boolean;
  } = {},
): Promise<(T | undefined)[]> {
  const limit = Math.max(1, Math.min(8, Math.floor(opts.readConcurrency ?? 3)));
  const results: (T | undefined)[] = new Array(jobs.length);
  for (let index = 0; index < jobs.length;) {
    const job = jobs[index];
    if (job.effect === "write" || job.barrier) {
      const result = await job.run();
      results[index] = result;
      index++;
      if (opts.shouldStop?.(result)) break;
      continue;
    }
    const reads: number[] = [];
    const activeKeys = new Set<string>();
    while (index < jobs.length && reads.length < limit) {
      const candidate = jobs[index];
      if (candidate.effect === "write" || candidate.barrier) break;
      if (activeKeys.has(candidate.conflictKey)) break;
      reads.push(index);
      activeKeys.add(candidate.conflictKey);
      index++;
    }
    const completed = await Promise.all(reads.map(async (readIndex) => {
      const result = await jobs[readIndex].run();
      results[readIndex] = result;
      return result;
    }));
    if (opts.shouldStop && completed.some(opts.shouldStop)) break;
  }
  return results;
}
