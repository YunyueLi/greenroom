export interface DeliveryPolicyItem {
  group: string;
  sev: string;
}

export declare function isDeliveryBlocker(item: DeliveryPolicyItem): boolean;

export interface ShareSnapshotLinkIdentity {
  hash?: string;
  resumeFileId?: string;
  documentId?: string;
  versionId?: string;
  revision?: number;
  contentHash?: string;
  language?: string;
}

export interface ShareSnapshotArtifactIdentity {
  resumeFileId: string;
  documentId: string;
  versionId?: string;
  revision: number;
  textHash: string;
  language: string;
}

export declare function isShareSnapshotCurrent(
  link: ShareSnapshotLinkIdentity,
  artifact: ShareSnapshotArtifactIdentity,
  snapshotHash: string,
): boolean;

export declare function shareMatchesArtifact(
  link: ShareSnapshotLinkIdentity,
  artifact: ShareSnapshotArtifactIdentity,
): boolean;
