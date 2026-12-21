/**
 * 持久化的运行态在新的执行环境里不可能继续。用稳定的内部哨兵值记录
 * 「上一次执行被中断」，err-text 会再翻成当前界面语言。
 */
export const INTERRUPTED_RUN_ERROR = "中断";
