/**
 * 只有会让文件本身失效的结构性错误才阻止交付。岗位要求缺口属于求职风险：
 * 它必须醒目、可回到岗位适配继续处理，但不能替用户决定“这份简历不许导出”。
 *
 * 这条规则保持为无依赖的 ES 模块，生产预览验收可以直接复用产品代码，避免依赖
 * Vite 开发服务器才会暴露的 /src 路径。
 *
 * @param {{ group: string, sev: string }} item
 */
export function isDeliveryBlocker(item) {
  return item.group === "hard" && item.sev === "red";
}

/**
 * 已保存的分享链接只有在“文档成品身份”和“此刻纸面快照”都完全一致时才能复用。
 * artifact 负责锁定正文版本；snapshotHash 来自 resume-share.buildSnapshot，因而同时
 * 覆盖纸上真实可见的隐藏经历、院校标签、版式变量与水印。旧链接没有 hash 时也不能
 * 猜成当前，必须重新冻结一次。
 *
 * @param {{
 *   hash?: string,
 *   resumeFileId?: string,
 *   documentId?: string,
 *   versionId?: string,
 *   revision?: number,
 *   contentHash?: string,
 *   language?: string
 * }} link
 * @param {{
 *   resumeFileId: string,
 *   documentId: string,
 *   versionId?: string,
 *   revision: number,
 *   textHash: string,
 *   language: string
 * }} artifact
 * @param {string} snapshotHash
 */
export function shareMatchesArtifact(link, artifact) {
  return link.resumeFileId === artifact.resumeFileId
    && link.documentId === artifact.documentId
    && link.versionId === artifact.versionId
    && link.revision === artifact.revision
    && link.contentHash === artifact.textHash
    && link.language === artifact.language;
}

export function isShareSnapshotCurrent(link, artifact, snapshotHash) {
  return !!snapshotHash
    && link.hash === snapshotHash
    && shareMatchesArtifact(link, artifact);
}
