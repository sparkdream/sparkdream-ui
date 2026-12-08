"use client";

import StakeOnTarget from "@/components/StakeOnTarget";
import Discussions from "@/components/forum/Discussions";
import { StakeTargetType } from "@/types/rep";
import { isAnonymousAddress } from "@/lib/shield";
import { useEffect, useRef, useState, useCallback } from "react";
import Image from "next/image";
import BlockEta from "@/components/BlockEta";
import {
  getCollection,
  listCollectionItems,
  getCollaborators,
  getCurationSummary,
  listCurationReviews,
  listCollectionHideRecordsByTarget,
  getCollectParams,
} from "@/lib/api";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { formatSpark } from "@/lib/utils";
import { REP_APPEAL_BOND_USPARK, REP_APPEAL_DEADLINE_SECONDS } from "@/types/rep";
import FederateContentForm from "@/components/federation/FederateContentForm";
import { useIsRepMember } from "@/hooks/useIsRepMember";
import { useTrustRank } from "@/hooks/useTrustRank";
import { useIsEligibleCurator } from "@/hooks/useIsEligibleCurator";
import { useIsEligibleSentinel } from "@/hooks/useIsEligibleSentinel";
import { useCommonsCouncil } from "@/hooks/useCommonsCouncil";
import { CollectMsgTypeUrls, ModerationAuthority } from "@/lib/tx";
import BlockTime from "@/components/BlockTime";
import CopyableAddress from "@/components/CopyableAddress";
import type {
  Collection,
  CollectionItem,
  Collaborator,
  CurationSummary,
  CurationReview,
  HideRecord,
} from "@/types/collect";
import { referenceTypeFromJSON, collaboratorRoleFromJSON, curationVerdictFromJSON } from "@sparkdreamnft/sparkdreamjs/sparkdream/collect/v1/types";
import {
  COLLECTION_TYPE_LABELS,
  COLLECTION_STATUS_LABELS,
  VISIBILITY_LABELS,
  REFERENCE_TYPE_LABELS,
  COLLABORATOR_ROLE_LABELS,
  CollaboratorRole,
  ReferenceType,
  CollectionStatus,
  ItemStatus,
  CurationVerdict,
  CURATION_VERDICT_LABELS,
  FlagTargetType,
  MODERATION_REASONS,
  MODERATION_REASON_LABELS,
  CollectionVisibility,
} from "@/types/collect";
import ErrorState from "@/components/ErrorState";
import ActionBanner from "@/components/ActionBanner";
import { useTxAction } from "@/hooks/useTxAction";
import AnonymousToggle from "@/components/AnonymousToggle";
import { SHIELD_PHASE_LABELS, useAnonymousSubmit } from "@/hooks/useShieldIdentity";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import ContentLicenseNotice from "@/components/license/ContentLicenseNotice";
import { CopyImageAddress, ImageLoadBar, RescanButton, ScannedLink } from "@/components/content/ScannedMedia";
import OnChainReferencePanel from "@/components/collections/OnChainReferencePanel";
import { containsDataURI, DATA_URI_FIELD_ERROR } from "@/lib/mediaLabels";
import { describeTxError } from "@/lib/errors";
import { useMyAliases } from "@/hooks/useMyAliases";
import { deferEffect } from "@/lib/deferEffect";

interface CollectionDetailProps {
  collectionId: string;
  onBack: () => void;
}

function formatDeposit(amount: string): string {
  if (!amount || amount === "0") return "0";
  const n = BigInt(amount);
  return (n / BigInt(1000000)).toLocaleString();
}

// x/collect's attribute limits (max_attributes_per_item, max_attribute_key_length,
// max_attribute_value_length). These are the chain defaults, used until the
// live params load and if they don't.
const DEFAULT_ATTR_LIMITS = { count: 20, key: 64, value: 256 };

const byteLength = (s: string) => new TextEncoder().encode(s).length;

function linkHostname(uri: string): string | null {
  try {
    return new URL(uri).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export default function CollectionDetail({ collectionId, onBack }: CollectionDetailProps) {
  const dream = useDreamDenom();
  const { config } = useChainConfig();
  const { address, signAndBroadcast } = useWallet();
  const { isMine } = useMyAliases();
  const [anonVotes, setAnonVotes] = useState(false);
  const { submit: submitAnonymously, phase: anonPhase, shield } = useAnonymousSubmit();
  const isMember = useIsRepMember(address);
  const cannotUpvote = address ? isMember === false : false;
  const isCurator = useIsEligibleCurator(address);
  const isSentinel = useIsEligibleSentinel(address);
  const { isOpsCommitteeMember } = useCommonsCouncil(address);
  // Hide is open to either moderation authority; an account holding both roles
  // must pick which one it acts under (default: the accountable sentinel path).
  // Mirrors the forum ThreadDetail authority disambiguation.
  const canHideContent = isSentinel || isOpsCommitteeMember;
  const hideAuthorityIsAmbiguous = isSentinel && isOpsCommitteeMember;
  const rank = useTrustRank(address);
  // Default trust gates (chain enforces the real param). Pin: collect
  // pin_min_trust_level default ESTABLISHED. Make permanent:
  // make_permanent_min_trust_level default PROVISIONAL.
  const canPin = rank !== null && rank >= 2;
  const canMakePermanent = rank !== null && rank >= 1;

  const [collection, setCollection] = useState<Collection | null>(null);
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [curation, setCuration] = useState<CurationSummary | null>(null);
  const [reviews, setReviews] = useState<CurationReview[]>([]);
  // Active hide record on the collection itself (target_type COLLECTION), if any.
  const [hideRecord, setHideRecord] = useState<HideRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<"items" | "collaborators" | "curation">("items");
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  // Item images point at arbitrary hosts. None load until content scanners
  // have cleared the URI (docs/content-scanning.md §6), and then only when the
  // viewer asks, since loading one shares the viewer's IP with that host.
  // Item id -> blob URL of the verified bytes (ImageLoadBar).
  const [loadedImages, setLoadedImages] = useState<Map<string, string>>(() => new Map());
  const { pending: actionLoading, error: actionError, clearError, run } = useTxAction();
  // Open state for the "federate to a peer" form. Owner-only: the chain
  // takes the signer as the content creator.
  const [federating, setFederating] = useState(false);

  // Curator review form (curation tab).
  const [showRateForm, setShowRateForm] = useState(false);
  const [rateVerdict, setRateVerdict] = useState<string>(CurationVerdict.UP);
  const [rateTags, setRateTags] = useState("");
  const [rateComment, setRateComment] = useState("");

  // Challenge form, keyed by the review being challenged.
  const [challengeReviewId, setChallengeReviewId] = useState<string | null>(null);
  const [challengeReason, setChallengeReason] = useState("");

  // Flag / hide reason form. `flagTarget` is `${type}:${id}` of the open form;
  // `flagMode` selects whether the submit flags (member) or hides (sentinel).
  const [flagTarget, setFlagTarget] = useState<string | null>(null);
  const [flagMode, setFlagMode] = useState<"flag" | "hide">("flag");
  const [flagReason, setFlagReason] = useState<number>(MODERATION_REASONS[0].value);
  const [flagReasonText, setFlagReasonText] = useState("");
  // When the account is both sentinel and committee, this opt-in switches the
  // hide from the default sentinel path to an explicit council hide.
  const [hideAsCouncil, setHideAsCouncil] = useState(false);

  // Add item form
  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemTitle, setNewItemTitle] = useState("");
  const [newItemDesc, setNewItemDesc] = useState("");
  const [newItemImageUri, setNewItemImageUri] = useState("");
  const [newItemRefType, setNewItemRefType] = useState<string>(ReferenceType.LINK);
  const [newItemLinkUri, setNewItemLinkUri] = useState("");
  // NFT reference
  const [newItemNftChainId, setNewItemNftChainId] = useState("");
  const [newItemNftContract, setNewItemNftContract] = useState("");
  const [newItemNftTokenId, setNewItemNftTokenId] = useState("");
  const [newItemNftStandard, setNewItemNftStandard] = useState("");
  const [newItemNftTokenUri, setNewItemNftTokenUri] = useState("");
  // On-chain reference
  const [newItemOnChainModule, setNewItemOnChainModule] = useState("");
  const [newItemOnChainEntityType, setNewItemOnChainEntityType] = useState("");
  const [newItemOnChainEntityId, setNewItemOnChainEntityId] = useState("");
  // Custom reference
  const [newItemCustomLabel, setNewItemCustomLabel] = useState("");
  const [newItemCustomValue, setNewItemCustomValue] = useState("");
  // Free-form key/value attributes; rows left entirely empty are not sent.
  const [newItemAttrs, setNewItemAttrs] = useState<{ key: string; value: string }[]>([]);
  const [attrLimits, setAttrLimits] = useState(DEFAULT_ATTR_LIMITS);
  // The item being edited; null while the form adds a new one. The same form
  // serves both, because MsgUpdateItem replaces every field of the item.
  const [editingItem, setEditingItem] = useState<CollectionItem | null>(null);
  const itemFormRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!showAddItem) return;
    let cancelled = false;
    getCollectParams()
      .then(({ params }) => {
        if (cancelled) return;
        const num = (v: unknown, fallback: number) => (Number(v) > 0 ? Number(v) : fallback);
        setAttrLimits({
          count: num(params.max_attributes_per_item, DEFAULT_ATTR_LIMITS.count),
          key: num(params.max_attribute_key_length, DEFAULT_ATTR_LIMITS.key),
          value: num(params.max_attribute_value_length, DEFAULT_ATTR_LIMITS.value),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showAddItem]);

  // Add collaborator form
  const [showAddCollab, setShowAddCollab] = useState(false);
  const [newCollabAddress, setNewCollabAddress] = useState("");
  const [newCollabRole, setNewCollabRole] = useState<string>(CollaboratorRole.EDITOR);

  const refFieldCls =
    "w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none";
  const refFieldErrCls =
    "w-full rounded-lg border border-red-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-red-600 focus:outline-none";

  // x/collect rejects a data URI in image_uri, link.uri, nft.token_uri and
  // custom.value (ErrDataURINotAllowed, docs/content-scanning.md §3.3). Only
  // the selected reference type's fields are sent, so only those are checked.
  const dataUriErr = (v: string) => (containsDataURI(v.trim()) ? DATA_URI_FIELD_ERROR : null);
  const imageUriError = dataUriErr(newItemImageUri);
  const linkUriError = newItemRefType === ReferenceType.LINK ? dataUriErr(newItemLinkUri) : null;
  const nftTokenUriError = newItemRefType === ReferenceType.NFT ? dataUriErr(newItemNftTokenUri) : null;
  const customValueError = newItemRefType === ReferenceType.CUSTOM ? dataUriErr(newItemCustomValue) : null;
  const itemHasDataUri = !!(imageUriError || linkUriError || nftTokenUriError || customValueError);

  // Attribute rows, checked against the chain's limits (bytes, not characters)
  // so a bad row is caught here and not by a failed transaction.
  const attrErrors = newItemAttrs.map((a) => {
    const k = a.key.trim();
    const v = a.value.trim();
    if (!k && !v) return null;
    if (!k) return "Add a name for this attribute.";
    if (!v) return "Add a value for this attribute.";
    if (byteLength(k) > attrLimits.key) return `The name is longer than ${attrLimits.key} bytes.`;
    if (byteLength(v) > attrLimits.value) return `The value is longer than ${attrLimits.value} bytes.`;
    return dataUriErr(v) || dataUriErr(k);
  });
  // A custom reference's extra pairs, kept through an edit, count toward the
  // chain's per-item attribute limit.
  const customExtraCount =
    editingItem && newItemRefType === ReferenceType.CUSTOM ? editingItem.custom?.extra?.length || 0 : 0;
  const itemAttrsInvalid =
    attrErrors.some(Boolean) ||
    newItemAttrs.filter((a) => a.key.trim() && a.value.trim()).length > attrLimits.count - customExtraCount;

  const isOwner = isMine(collection?.owner);
  const isEphemeral = Boolean(collection?.expires_at && collection.expires_at !== "0");
  const isCollectionActive = collection?.status === CollectionStatus.ACTIVE;
  const isImmutable = Boolean(collection?.immutable);

  // The caller's own collaborator record (if any) drives write/manage gating,
  // mirroring x/collect's HasWriteAccess / IsOwnerOrAdmin helpers.
  const myCollab = collaborators.find((c) => isMine(c.address));
  const myRole = isOwner ? "owner" : myCollab?.role;
  const isAdminCollab = myRole === CollaboratorRole.ADMIN;
  // Owner or EDITOR/ADMIN collaborator may add/remove items (chain also
  // requires non-owner editors to be x/rep members — surfaced via cannotUpvote).
  const canWrite =
    !isImmutable &&
    (isOwner || myRole === CollaboratorRole.EDITOR || isAdminCollab);
  // Owner or ADMIN collaborator may add/remove/retitle collaborators.
  const canManageCollabs = !isImmutable && (isOwner || isAdminCollab);
  // Hidden items are suppressed for the public; moderators (sentinels and
  // committee members), curators, and the owner still see them (badged) so
  // they can review, hide, or appeal.
  const canSeeHidden = canHideContent || isCurator || isOwner;
  const visibleItems = canSeeHidden
    ? items
    : items.filter((item) => item.status !== ItemStatus.HIDDEN);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [colRes, itemsRes, collabRes] = await Promise.all([
        getCollection(collectionId),
        listCollectionItems(collectionId, { limit: "50" }),
        getCollaborators(collectionId).catch(() => ({ collaborators: [] })),
      ]);
      setCollection(colRes.collection);
      setItems(itemsRes.items || []);
      setCollaborators(collabRes.collaborators || []);

      getCurationSummary(collectionId)
        .then((r) => setCuration(r.summary))
        .catch(() => setCuration(null));

      listCurationReviews(collectionId, { limit: "50", reverse: true })
        .then((r) => setReviews(r.reviews || []))
        .catch(() => setReviews([]));

      listCollectionHideRecordsByTarget(collectionId, FlagTargetType.COLLECTION)
        .then((r) => setHideRecord((r.hide_records || []).find((h) => !h.resolved) ?? null))
        .catch(() => setHideRecord(null));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [collectionId]);

  useEffect(() => deferEffect(() => {
    fetchData();
  }), [fetchData]);

  // The chain requires the reference object matching the selected type to be
  // present (ErrInvalidReference / "reference type/data mismatch" otherwise),
  // so we require each type's identifying fields before allowing submit.
  const isRefReady = () => {
    switch (newItemRefType) {
      case ReferenceType.LINK:
        return newItemLinkUri.trim() !== "";
      case ReferenceType.NFT:
        return (
          newItemNftChainId.trim() !== "" &&
          newItemNftContract.trim() !== "" &&
          newItemNftTokenId.trim() !== ""
        );
      case ReferenceType.ON_CHAIN:
        return (
          newItemOnChainModule.trim() !== "" &&
          newItemOnChainEntityType.trim() !== "" &&
          newItemOnChainEntityId.trim() !== ""
        );
      case ReferenceType.CUSTOM:
        return newItemCustomLabel.trim() !== "" && newItemCustomValue.trim() !== "";
      case ReferenceType.UNSPECIFIED:
        // Only offered when editing an item that was created without one.
        return editingItem !== null;
      default:
        return false;
    }
  };

  const resetItemForm = () => {
    setNewItemTitle("");
    setNewItemDesc("");
    setNewItemImageUri("");
    setNewItemRefType(ReferenceType.LINK);
    setNewItemLinkUri("");
    setNewItemNftChainId("");
    setNewItemNftContract("");
    setNewItemNftTokenId("");
    setNewItemNftStandard("");
    setNewItemNftTokenUri("");
    setNewItemOnChainModule("");
    setNewItemOnChainEntityType("");
    setNewItemOnChainEntityId("");
    setNewItemCustomLabel("");
    setNewItemCustomValue("");
    setNewItemAttrs([]);
    setEditingItem(null);
  };

  // Open the item form filled with an existing item's fields.
  const startEditItem = (item: CollectionItem) => {
    setNewItemTitle(item.title || "");
    setNewItemDesc(item.description || "");
    setNewItemImageUri(item.image_uri || "");
    setNewItemRefType(item.reference_type || ReferenceType.UNSPECIFIED);
    setNewItemLinkUri(item.link?.uri || "");
    setNewItemNftChainId(item.nft?.chain_id || "");
    setNewItemNftContract(item.nft?.contract_address || "");
    setNewItemNftTokenId(item.nft?.token_id || "");
    setNewItemNftStandard(item.nft?.token_standard || "");
    setNewItemNftTokenUri(item.nft?.token_uri || "");
    setNewItemOnChainModule(item.on_chain?.module || "");
    setNewItemOnChainEntityType(item.on_chain?.entity_type || "");
    setNewItemOnChainEntityId(item.on_chain?.entity_id || "");
    setNewItemCustomLabel(item.custom?.type_label || "");
    setNewItemCustomValue(item.custom?.value || "");
    setNewItemAttrs((item.attributes || []).map((a) => ({ key: a.key, value: a.value })));
    setEditingItem(item);
    setShowAddItem(true);
    // The form sits above the list; bring it into view once it has rendered.
    setTimeout(() => itemFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };

  const handleAddItem = async () => {
    if (!address || !newItemTitle.trim() || !isRefReady() || itemHasDataUri || itemAttrsInvalid) return;
    await run("add-item", async () => {
      const value: Record<string, unknown> = {
        creator: address,
        // collection_id / id are uint64; pass BigInt so sparkdreamjs's amino
        // override `!== BigInt(0)` survives strict equality. String values
        // happen to fail-open the check (any non-zero string is unequal to
        // BigInt(0)), but for robustness we normalize at the call site.
        // MsgAddItem names the collection; MsgUpdateItem names the item.
        ...(editingItem ? { id: BigInt(editingItem.id) } : { collectionId: BigInt(collectionId) }),
        title: newItemTitle.trim(),
        description: newItemDesc.trim(),
        imageUri: newItemImageUri.trim(),
        // ReferenceType is a proto3 int32 enum; the form holds the enum-string
        // key (e.g. "REFERENCE_TYPE_LINK") for the <select>. Convert to int
        // before broadcast so the proto encoder doesn't NaN-coerce it to 0
        // and amino sigverify doesn't fail on the string vs reconstructed
        // int mismatch (same pattern as ProjectList.tsx).
        referenceType: referenceTypeFromJSON(newItemRefType),
      };
      const sameLink = !!editingItem && editingItem.link?.uri === newItemLinkUri.trim();
      // Attach the reference payload matching the selected type. The proto
      // message fields are camelCase in the generated registry (nft, link,
      // onChain, custom); empty optional strings are dropped by amino
      // omitempty on both signer and verifier, so they stay sigverify-safe.
      switch (newItemRefType) {
        case ReferenceType.LINK:
          value.link = {
            uri: newItemLinkUri.trim(),
            // An update replaces the whole item, so keep the stored hash and
            // type the form doesn't show, but only while they still describe
            // the same URI.
            contentHash: sameLink ? editingItem?.link?.content_hash || "" : "",
            contentType: sameLink ? editingItem?.link?.content_type || "" : "",
          };
          break;
        case ReferenceType.NFT:
          value.nft = {
            chainId: newItemNftChainId.trim(),
            contractAddress: newItemNftContract.trim(),
            tokenId: newItemNftTokenId.trim(),
            tokenStandard: newItemNftStandard.trim(),
            tokenUri: newItemNftTokenUri.trim(),
          };
          break;
        case ReferenceType.ON_CHAIN:
          value.onChain = {
            module: newItemOnChainModule.trim(),
            entityType: newItemOnChainEntityType.trim(),
            entityId: newItemOnChainEntityId.trim(),
          };
          break;
        case ReferenceType.CUSTOM:
          value.custom = {
            typeLabel: newItemCustomLabel.trim(),
            value: newItemCustomValue.trim(),
            // Kept on an update: the form has no fields for them.
            extra: (editingItem?.custom?.extra || []).map((e) => ({ key: e.key, value: e.value })),
          };
          break;
      }
      const attributes = newItemAttrs
        .map((a) => ({ key: a.key.trim(), value: a.value.trim() }))
        .filter((a) => a.key && a.value);
      if (attributes.length > 0) value.attributes = attributes;
      await signAndBroadcast([{
        typeUrl: editingItem ? CollectMsgTypeUrls.UpdateItem : CollectMsgTypeUrls.AddItem,
        value,
      }]);
      resetItemForm();
      setShowAddItem(false);
      await fetchData();
    }, (raw) => describeTxError(raw) || (editingItem ? "Failed to save the item" : "Failed to add item"));
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!address) return;
    await run(`remove-${itemId}`, async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.RemoveItem,
        // item id is uint64; same Number-vs-BigInt normalization rationale
        // as the other uint64 ids in this file — see handleAddItem above.
        value: { creator: address, id: BigInt(itemId) },
      }]);
      await fetchData();
    }, "Failed to remove item");
  };

  const handleAddCollaborator = async () => {
    if (!address || !newCollabAddress.trim()) return;
    await run("add-collab", async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.AddCollaborator,
        value: {
          creator: address,
          collectionId: BigInt(collectionId),
          address: newCollabAddress.trim(),
          // Same int32-enum-as-string fix as referenceType above.
          role: collaboratorRoleFromJSON(newCollabRole),
        },
      }]);
      setNewCollabAddress("");
      setShowAddCollab(false);
      await fetchData();
    }, "Failed to add collaborator");
  };

  // Promote/demote a collaborator (MsgUpdateCollaboratorRole). Only the owner
  // may grant or revoke ADMIN; admins can manage EDITOR roles among non-admins.
  const handleUpdateCollaboratorRole = async (collabAddress: string, role: string) => {
    if (!address) return;
    await run(`role-${collabAddress}`, async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.UpdateCollaboratorRole,
        value: {
          creator: address,
          collectionId: BigInt(collectionId),
          address: collabAddress,
          role: collaboratorRoleFromJSON(role),
        },
      }]);
      await fetchData();
    }, "Failed to update role");
  };

  const handleRemoveCollaborator = async (collabAddress: string) => {
    if (!address) return;
    await run(`remove-collab-${collabAddress}`, async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.RemoveCollaborator,
        value: { creator: address, collectionId: BigInt(collectionId), address: collabAddress },
      }]);
      await fetchData();
    }, "Failed to remove collaborator");
  };

  const handleUpvote = async () => {
    if (!address) return;
    await run("upvote", async () => {
      // target_id is uint64; pass BigInt. target_type is int32 enum (1 =
      // COLLECTION) — Number stays a Number, the override uses `=== 0`.
      const value = { targetId: BigInt(collectionId), targetType: 1 };
      if (anonVotes) {
        await submitAnonymously(CollectMsgTypeUrls.UpvoteContent, (shieldAddress) => ({ creator: shieldAddress, ...value }));
      } else {
        await signAndBroadcast([{
          typeUrl: CollectMsgTypeUrls.UpvoteContent,
          value: { creator: address, ...value },
        }]);
      }
      await fetchData();
    }, "Failed to upvote");
  };

  const handleDeleteCollection = async () => {
    if (!address || !confirm("Delete this collection? This cannot be undone.")) return;
    await run("delete", async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.DeleteCollection,
        value: { creator: address, id: BigInt(collectionId) },
      }]);
      onBack();
    }, "Failed to delete collection");
  };

  // Pin/Unpin are display-only "feature" markers requiring a permanent
  // collection; the chain rejects pinning an ephemeral one (ErrCannotPinEphemeral).
  const handlePin = async (pin: boolean) => {
    if (!address) return;
    await run("pin", async () => {
      await signAndBroadcast([{
        typeUrl: pin ? CollectMsgTypeUrls.PinCollection : CollectMsgTypeUrls.UnpinCollection,
        value: { creator: address, collectionId: BigInt(collectionId) },
      }]);
      await fetchData();
    }, pin ? "Failed to pin" : "Failed to unpin");
  };

  // Promote an ephemeral collection to permanent (burns the deposit). Separate
  // lifecycle action from pinning, on the lower make_permanent_min_trust_level.
  const handleMakePermanent = async () => {
    if (!address || !confirm("Make this collection permanent? Its deposit is burned and it will no longer expire.")) return;
    await run("permanent", async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.MakeCollectionPermanent,
        value: { creator: address, collectionId: BigInt(collectionId) },
      }]);
      await fetchData();
    }, "Failed to make permanent");
  };

  const handleDownvote = async () => {
    if (!address) return;
    await run("downvote", async () => {
      const value = { targetId: BigInt(collectionId), targetType: FlagTargetType.COLLECTION };
      if (anonVotes) {
        await submitAnonymously(CollectMsgTypeUrls.DownvoteContent, (shieldAddress) => ({ creator: shieldAddress, ...value }));
      } else {
        await signAndBroadcast([{
          typeUrl: CollectMsgTypeUrls.DownvoteContent,
          value: { creator: address, ...value },
        }]);
      }
      await fetchData();
    }, "Failed to downvote");
  };

  // Submit a curator verdict (MsgRateCollection). Gated chain-side on a bonded
  // ROLE_TYPE_COLLECT_CURATOR in NORMAL/RECOVERY, min trust, min bonded age, and
  // the collection being ACTIVE with community feedback enabled.
  const handleRate = async () => {
    if (!address) return;
    await run("rate", async () => {
      const tags = rateTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.RateCollection,
        value: {
          creator: address,
          collectionId: BigInt(collectionId),
          // CurationVerdict is an int32 enum; convert from the enum-string the
          // form holds so amino sigverify sees the same int the chain rebuilds.
          verdict: curationVerdictFromJSON(rateVerdict),
          tags,
          comment: rateComment.trim(),
        },
      }]);
      setShowRateForm(false);
      setRateTags("");
      setRateComment("");
      await fetchData();
    }, "Failed to submit review");
  };

  // Challenge a curator's review (MsgChallengeReview). Locks challenge_deposit
  // DREAM; open to any member except the review's own curator.
  const handleChallenge = async (reviewId: string) => {
    if (!address || !challengeReason.trim()) return;
    await run(`challenge-${reviewId}`, async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.ChallengeReview,
        value: { creator: address, reviewId: BigInt(reviewId), reason: challengeReason.trim() },
      }]);
      setChallengeReviewId(null);
      setChallengeReason("");
      await fetchData();
    }, "Failed to challenge review");
  };

  // Flag (member) or hide (sentinel) a collection or item. targetType is the
  // numeric FlagTargetType; reason fields carry the int enum + free text.
  const submitFlagOrHide = async (targetId: string, targetType: number) => {
    if (!address) return;
    const key = `${flagMode}-${targetType}:${targetId}`;
    await run(key, async () => {
      if (flagMode === "flag") {
        await signAndBroadcast([{
          typeUrl: CollectMsgTypeUrls.FlagContent,
          value: {
            creator: address,
            targetId: BigInt(targetId),
            targetType,
            reason: flagReason,
            reasonText: flagReasonText.trim(),
          },
        }]);
      } else {
        // Send the authority explicitly so the chain never has to guess: an
        // account holding both roles defaults to the sentinel path and only
        // gov-hides when it opts in via the toggle. Single-role accounts get
        // the one path they are eligible for.
        const authority = hideAuthorityIsAmbiguous
          ? hideAsCouncil
            ? ModerationAuthority.COUNCIL
            : ModerationAuthority.SENTINEL
          : isSentinel
            ? ModerationAuthority.SENTINEL
            : ModerationAuthority.COUNCIL;
        await signAndBroadcast([{
          typeUrl: CollectMsgTypeUrls.HideContent,
          value: {
            creator: address,
            targetId: BigInt(targetId),
            targetType,
            reasonCode: flagReason,
            reasonText: flagReasonText.trim(),
            authority,
          },
        }]);
      }
      setFlagTarget(null);
      setFlagReasonText("");
      await fetchData();
    }, "Action failed");
  };

  // Owner/adder appeals a sentinel hide (MsgAppealHide). Since chain commit
  // 0a25eaf this opens an x/rep moderation appeal (GOV_ACTION_TYPE_COLLECT_HIDE):
  // x/rep charges its fixed SPARK appeal bond, seats a jury and owns the deadline.
  const handleAppeal = async (hideRecordId: string) => {
    if (!address) return;
    await run("appeal", async () => {
      await signAndBroadcast([{
        typeUrl: CollectMsgTypeUrls.AppealHide,
        value: { creator: address, hideRecordId: BigInt(hideRecordId) },
      }]);
      await fetchData();
    }, "Failed to appeal");
  };

  // Shared flag/hide reason form, rendered inline for collection or item rows.
  const openFlagForm = (targetType: number, targetId: string, mode: "flag" | "hide") => {
    setFlagMode(mode);
    setFlagReason(MODERATION_REASONS[0].value);
    setFlagReasonText("");
    setHideAsCouncil(false);
    setFlagTarget(`${targetType}:${targetId}`);
  };

  const renderFlagForm = (targetType: number, targetId: string) => {
    if (flagTarget !== `${targetType}:${targetId}`) return null;
    const key = `${flagMode}-${targetType}:${targetId}`;
    return (
      <div className="mt-3 space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
        <p className="text-xs font-medium text-zinc-400">
          {flagMode === "flag" ? "Flag for moderator review" : "Hide content"}
        </p>
        {/* Make the acting authority explicit and visible. When the account
            holds both roles, gov-hiding is an opt-in toggle (default:
            sentinel). Otherwise we label the single path the account is
            eligible for. Mirrors MsgHideContent.authority on the chain. */}
        {flagMode === "hide" && (
          hideAuthorityIsAmbiguous ? (
            <div className="space-y-1.5">
              <label className="flex items-start gap-2 text-[11px] text-zinc-300">
                <input
                  type="radio"
                  name={`hide-authority-${targetType}-${targetId}`}
                  checked={!hideAsCouncil}
                  onChange={() => setHideAsCouncil(false)}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium text-zinc-200">Hide as sentinel</span>
                  {" "}— commits your sentinel bond, the author can appeal, self-correctable within the unhide window.
                </span>
              </label>
              <label className="flex items-start gap-2 text-[11px] text-amber-300/80">
                <input
                  type="radio"
                  name={`hide-authority-${targetType}-${targetId}`}
                  checked={hideAsCouncil}
                  onChange={() => setHideAsCouncil(true)}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium text-amber-300">Hide as committee</span>
                  {" "}— council hide: no bond committed, reversal only via a Commons Operations Committee proposal.
                </span>
              </label>
            </div>
          ) : isSentinel ? (
            <p className="text-[11px] text-zinc-500">
              Acting as a bonded sentinel. This commits your sentinel bond and can
              be self-corrected within the unhide window.
            </p>
          ) : (
            <p className="text-[11px] text-amber-300/80">
              Acting as Commons Operations Committee. Recorded as a council hide:
              no sentinel bond is committed, and reversal goes through a council
              proposal rather than the sentinel self-correct window.
            </p>
          )
        )}
        <select
          value={flagReason}
          onChange={(e) => setFlagReason(Number(e.target.value))}
          className="sd-select"
        >
          {MODERATION_REASONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
        <input
          value={flagReasonText}
          onChange={(e) => setFlagReasonText(e.target.value)}
          placeholder="Reason detail (optional)"
          className={refFieldCls}
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => submitFlagOrHide(targetId, targetType)}
            disabled={actionLoading === key}
            className={`rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-50 ${
              flagMode === "hide"
                ? "border-red-800/50 text-red-400 hover:border-red-700 hover:bg-red-900/20"
                : "border-amber-700/50 text-amber-400 hover:bg-amber-900/20"
            }`}
          >
            {actionLoading === key ? "..." : flagMode === "flag" ? "Submit flag" : "Confirm hide"}
          </button>
          <button
            type="button"
            onClick={() => setFlagTarget(null)}
            className="text-xs text-zinc-500 hover:text-zinc-300"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-zinc-800" />
        <div className="h-32 animate-pulse sd-hull-tile rounded-xl" />
        <div className="h-48 animate-pulse sd-hull-tile rounded-xl" />
      </div>
    );
  }

  if (error || !collection) {
    return (
      <div>
        <button onClick={onBack} className="mb-4 text-sm text-zinc-400 hover:text-zinc-200">
          &larr; Back
        </button>
        <ErrorState error={error} onRetry={fetchData} fallback="Collection not found" />
      </div>
    );
  }

  // A hidden collection's contents are concealed from the public on direct
  // navigation, mirroring how Swarm conceals a hidden spark's body: the shell
  // (name, owner, status) still renders, but the description and items are
  // replaced by a moderation notice. Those who can act on it -- the owner (to
  // appeal) and sentinels/curators (to review) -- still see everything.
  if (collection.status === CollectionStatus.HIDDEN && !canSeeHidden) {
    return (
      <div>
        <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-zinc-400 transition-colors hover:text-zinc-200">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
          Back
        </button>
        <div className="sd-hull-tile rounded-xl p-5">
          <h2 className="text-xl font-bold text-white">{collection.name || `Collection #${collection.id}`}</h2>
          <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
            <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-medium text-red-400">Hidden</span>
            <span>Owner</span>
            <CopyableAddress address={collection.owner} nested />
          </div>
          <p className="mt-4 text-sm italic text-zinc-500">
            This collection was hidden by moderation.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Back button */}
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-zinc-400 transition-colors hover:text-zinc-200">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
        </svg>
        Back
      </button>

      {/* Collection header */}
      <div className="sd-hull-tile rounded-xl p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold text-white">{collection.name || `Collection #${collection.id}`}</h2>
            {collection.description && (
              <p className="mt-1 text-sm text-zinc-400">{collection.description}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleUpvote}
              disabled={actionLoading === "upvote" || cannotUpvote}
              title={cannotUpvote ? "Only existing members can upvote" : undefined}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:text-emerald-400 disabled:opacity-50"
            >
              {actionLoading === "upvote" ? (anonPhase ? "Proving…" : "...") : `+${collection.upvote_count || 0}`}
            </button>
            <button
              onClick={handleDownvote}
              disabled={actionLoading === "downvote" || cannotUpvote}
              title={cannotUpvote ? "Only existing members can downvote" : `Downvoting costs ${dream}`}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:text-red-400 disabled:opacity-50"
            >
              {actionLoading === "downvote" ? (anonPhase ? "Proving…" : "...") : `-${collection.downvote_count || 0}`}
            </button>
            {!isOwner && !cannotUpvote && (
              <button
                onClick={() => openFlagForm(FlagTargetType.COLLECTION, collection.id, "flag")}
                disabled={!!actionLoading}
                title="Flag this collection for moderator review"
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-amber-700/60 hover:text-amber-400 disabled:opacity-50"
              >
                Flag
              </button>
            )}
            {canHideContent && !hideRecord && isCollectionActive && (
              <button
                onClick={() => openFlagForm(FlagTargetType.COLLECTION, collection.id, "hide")}
                disabled={!!actionLoading}
                title="Hide this collection (sentinel or committee)"
                className="rounded-lg border border-red-800/50 px-3 py-1.5 text-xs text-red-400 transition-colors hover:border-red-700 hover:bg-red-900/20 disabled:opacity-50"
              >
                Hide
              </button>
            )}
            {isCollectionActive && isEphemeral && (
              <button
                onClick={handleMakePermanent}
                disabled={actionLoading === "permanent" || !canMakePermanent}
                title={canMakePermanent ? "Preserve this collection so it no longer expires (burns its deposit)" : "Requires Provisional trust level or higher"}
                className="rounded-lg border border-emerald-700/50 px-3 py-1.5 text-xs text-emerald-400 transition-colors hover:bg-emerald-900/20 disabled:opacity-50"
              >
                {actionLoading === "permanent" ? "..." : "Make permanent"}
              </button>
            )}
            {isCollectionActive && !isEphemeral && !collection.pinned && (
              <button
                onClick={() => handlePin(true)}
                disabled={actionLoading === "pin" || !canPin}
                title={canPin ? "Feature this collection" : "Pinning requires Established trust level or higher"}
                className="rounded-lg border border-amber-700/50 px-3 py-1.5 text-xs text-amber-400 transition-colors hover:bg-amber-900/20 disabled:opacity-50"
              >
                {actionLoading === "pin" ? "..." : "Pin"}
              </button>
            )}
            {isCollectionActive && !isEphemeral && collection.pinned && (
              <button
                onClick={() => handlePin(false)}
                disabled={actionLoading === "pin" || !canPin}
                title={canPin ? undefined : "Unpinning requires Established trust level or higher"}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 disabled:opacity-50"
              >
                {actionLoading === "pin" ? "..." : "Unpin"}
              </button>
            )}
            {isOwner && (
              <button
                onClick={() => setFederating((v) => !v)}
                title="Publish this collection to a federated peer chain"
                className="rounded-lg border border-sky-800/50 px-3 py-1.5 text-xs text-sky-400 transition-colors hover:border-sky-700 hover:bg-sky-900/20"
              >
                {federating ? "Cancel" : "Federate"}
              </button>
            )}
            {isOwner && (
              <button
                onClick={handleDeleteCollection}
                disabled={actionLoading === "delete"}
                className="rounded-lg border border-red-800/50 px-3 py-1.5 text-xs text-red-400 transition-colors hover:border-red-700 hover:bg-red-900/20 disabled:opacity-50"
              >
                Delete
              </button>
            )}
          </div>
        </div>

        {federating && (
          <div className="mt-4">
            <FederateContentForm
              contentType="collection"
              localContentId={collection.id}
              defaultTitle={collection.name || `Collection #${collection.id}`}
              defaultBody={collection.description || ""}
              onDone={() => setFederating(false)}
              onCancel={() => setFederating(false)}
            />
          </div>
        )}

        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-zinc-500">Type</dt>
            <dd className="text-zinc-300">{COLLECTION_TYPE_LABELS[collection.type] || collection.type}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Visibility</dt>
            <dd className="text-zinc-300">{VISIBILITY_LABELS[collection.visibility] || collection.visibility}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Status</dt>
            <dd className="text-zinc-300">
              {COLLECTION_STATUS_LABELS[collection.status] || collection.status}
              {collection.pinned && <span className="ml-1.5 text-amber-400">· Pinned</span>}
              {isEphemeral && <span className="ml-1.5 text-yellow-500">· Ephemeral</span>}
              {collection.status === CollectionStatus.PENDING &&
                !collection.endorsed_by &&
                collection.endorsement_pending_until &&
                collection.endorsement_pending_until !== "0" && (
                  <span className="mt-0.5 block text-xs text-amber-400">
                    Removed <BlockEta height={collection.endorsement_pending_until} /> unless endorsed
                  </span>
                )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Items</dt>
            <dd className="text-zinc-300">{collection.item_count}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Owner</dt>
            <dd className="font-mono text-xs text-zinc-300"><CopyableAddress address={collection.owner} /></dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Deposit</dt>
            <dd className="text-zinc-300">{formatDeposit(collection.deposit_amount)}</dd>
          </div>
          {collection.created_at && (
            <div>
              <dt className="text-xs text-zinc-500">Created</dt>
              <dd className="text-zinc-300"><BlockTime height={collection.created_at} /></dd>
            </div>
          )}
          {collection.sponsored_by && (
            <div>
              <dt className="text-xs text-zinc-500">Sponsor</dt>
              <dd className="font-mono text-xs text-zinc-300"><CopyableAddress address={collection.sponsored_by} /></dd>
            </div>
          )}
        </dl>

        {collection.tags?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {collection.tags.map((tag) => (
              <span key={tag} className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-400">{tag}</span>
            ))}
          </div>
        )}

        {curation && (curation.up_count > 0 || curation.down_count > 0) && (
          <div className="mt-3 border-t border-zinc-800 pt-3">
            <p className="text-xs font-medium text-zinc-500">Curation</p>
            <div className="mt-1 flex items-center gap-4 text-xs">
              <span className="text-emerald-400">{curation.up_count} up</span>
              <span className="text-red-400">{curation.down_count} down</span>
              {curation.top_tags?.length > 0 && (
                <span className="text-zinc-500">
                  Tags: {curation.top_tags.map((t) => t.tag).join(", ")}
                </span>
              )}
            </div>
          </div>
        )}

        {hideRecord && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-800/50 bg-red-900/15 px-3 py-2 text-xs text-red-300">
            <span>
              Hidden by a sentinel
              {hideRecord.reason_code && (
                <> for {MODERATION_REASON_LABELS[hideRecord.reason_code] || hideRecord.reason_code}</>
              )}
              {hideRecord.reason_text ? `: ${hideRecord.reason_text}` : "."}
              {hideRecord.appealed && <span className="ml-1 text-amber-300">Appeal pending.</span>}
            </span>
            {isOwner && !hideRecord.appealed && (
              <button
                onClick={() => handleAppeal(hideRecord.id)}
                disabled={actionLoading === "appeal"}
                title={`Appeal this hide. A jury decides it within ${Math.round(REP_APPEAL_DEADLINE_SECONDS / 86400)} days, and you post a ${formatSpark(REP_APPEAL_BOND_USPARK)} ${config.displayDenom} appeal bond, refunded if the hide is overturned.`}
                className="shrink-0 rounded-md border border-red-700/60 px-2.5 py-1 font-medium text-red-200 hover:bg-red-900/30 disabled:opacity-50"
              >
                {actionLoading === "appeal" ? "Appealing…" : "Appeal"}
              </button>
            )}
          </div>
        )}

        {flagTarget === `${FlagTargetType.COLLECTION}:${collection.id}` &&
          renderFlagForm(FlagTargetType.COLLECTION, collection.id)}

        {!isOwner && !cannotUpvote && (
          <div className="mt-3">
            <AnonymousToggle
              typeUrl={CollectMsgTypeUrls.UpvoteContent}
              checked={anonVotes}
              onChange={setAnonVotes}
              shield={shield}
              label="Vote anonymously"
              note="One anonymous vote per collection, up or down. Each vote takes about 10 seconds to prove."
            />
            {anonPhase && <p className="mt-1 text-xs text-zinc-400">{SHIELD_PHASE_LABELS[anonPhase]}</p>}
          </div>
        )}

        {isCollectionActive && (
          <StakeOnTarget
            className="mt-4"
            targetType={StakeTargetType.COLLECTION_CONTENT}
            targetId={collection.id}
            owner={collection.owner}
            renewal={isEphemeral && isAnonymousAddress(collection.owner) ? "collect" : null}
          />
        )}

        <ActionBanner message={actionError} onDismiss={clearError} className="mt-3" />
      </div>

      {/* Swarm threads about this collection. Only a public, unencrypted,
          active collection is a subject; its owner pins. */}
      {isCollectionActive && collection.visibility === CollectionVisibility.PUBLIC && !collection.encrypted && (
        <Discussions
          className="mb-4"
          subject={`collect/collection/${collection.id}`}
          managers={[collection.owner]}
        />
      )}

      {/* Tabs */}
      <div className="mt-4 flex gap-1 border-b border-zinc-800">
        {(["items", "collaborators", "curation"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm capitalize transition-colors ${
              tab === t
                ? "border-b-2 border-indigo-500 text-indigo-400"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {t}
            {t === "items" && ` (${visibleItems.length})`}
            {t === "collaborators" && ` (${collaborators.length})`}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="mt-4">
        {/* Items tab */}
        {tab === "items" && (
          <div>
            {canWrite && (
              <div className="mb-4">
                {!showAddItem ? (
                  <button
                    onClick={() => setShowAddItem(true)}
                    className="sd-btn-crystal px-4 py-2"
                  >
                    Add item
                  </button>
                ) : (
                  <div ref={itemFormRef} className="sd-hull-tile scroll-mt-24 rounded-xl p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">{editingItem ? "Edit item" : "Add item"}</h3>
                      <button
                        type="button"
                        onClick={() => {
                          resetItemForm();
                          setShowAddItem(false);
                        }}
                        className="sd-btn sd-btn-secondary"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="space-y-3">
                      <input
                        value={newItemTitle}
                        onChange={(e) => setNewItemTitle(e.target.value)}
                        placeholder="Title"
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
                      />
                      <textarea
                        value={newItemDesc}
                        onChange={(e) => setNewItemDesc(e.target.value)}
                        placeholder="Description (optional)"
                        rows={2}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
                      />
                      <div>
                        <input
                          value={newItemImageUri}
                          onChange={(e) => setNewItemImageUri(e.target.value)}
                          placeholder="Image URI (optional)"
                          aria-invalid={!!imageUriError}
                          className={imageUriError ? refFieldErrCls : refFieldCls}
                        />
                        {imageUriError && <p className="mt-1 text-xs text-red-400">{imageUriError}</p>}
                      </div>
                      <div className="space-y-3">
                        <select
                          value={newItemRefType}
                          onChange={(e) => setNewItemRefType(e.target.value)}
                          className="sd-select"
                        >
                          {editingItem && (editingItem.reference_type || ReferenceType.UNSPECIFIED) === ReferenceType.UNSPECIFIED && (
                            <option value={ReferenceType.UNSPECIFIED}>No reference</option>
                          )}
                          <option value={ReferenceType.LINK}>Link</option>
                          <option value={ReferenceType.NFT}>NFT</option>
                          <option value={ReferenceType.ON_CHAIN}>Onchain</option>
                          <option value={ReferenceType.CUSTOM}>Custom</option>
                        </select>
                        {newItemRefType === ReferenceType.LINK && (
                          <div>
                            <input
                              value={newItemLinkUri}
                              onChange={(e) => setNewItemLinkUri(e.target.value)}
                              placeholder="Link URL"
                              aria-invalid={!!linkUriError}
                              className={linkUriError ? refFieldErrCls : refFieldCls}
                            />
                            {linkUriError && <p className="mt-1 text-xs text-red-400">{linkUriError}</p>}
                          </div>
                        )}
                        {newItemRefType === ReferenceType.NFT && (
                          <>
                            <input
                              value={newItemNftChainId}
                              onChange={(e) => setNewItemNftChainId(e.target.value)}
                              placeholder="Chain ID (e.g. eip155:1)"
                              className={refFieldCls}
                            />
                            <input
                              value={newItemNftContract}
                              onChange={(e) => setNewItemNftContract(e.target.value)}
                              placeholder="Contract address"
                              className={refFieldCls}
                            />
                            <input
                              value={newItemNftTokenId}
                              onChange={(e) => setNewItemNftTokenId(e.target.value)}
                              placeholder="Token ID"
                              className={refFieldCls}
                            />
                            <input
                              value={newItemNftStandard}
                              onChange={(e) => setNewItemNftStandard(e.target.value)}
                              placeholder="Token standard (optional, e.g. ERC721)"
                              className={refFieldCls}
                            />
                            <div>
                              <input
                                value={newItemNftTokenUri}
                                onChange={(e) => setNewItemNftTokenUri(e.target.value)}
                                placeholder="Token URI (optional)"
                                aria-invalid={!!nftTokenUriError}
                                className={nftTokenUriError ? refFieldErrCls : refFieldCls}
                              />
                              {nftTokenUriError && <p className="mt-1 text-xs text-red-400">{nftTokenUriError}</p>}
                            </div>
                          </>
                        )}
                        {newItemRefType === ReferenceType.ON_CHAIN && (
                          <>
                            <input
                              value={newItemOnChainModule}
                              onChange={(e) => setNewItemOnChainModule(e.target.value)}
                              placeholder="Module (e.g. blog)"
                              className={refFieldCls}
                            />
                            <input
                              value={newItemOnChainEntityType}
                              onChange={(e) => setNewItemOnChainEntityType(e.target.value)}
                              placeholder="Entity type (e.g. post)"
                              className={refFieldCls}
                            />
                            <input
                              value={newItemOnChainEntityId}
                              onChange={(e) => setNewItemOnChainEntityId(e.target.value)}
                              placeholder="Entity ID"
                              className={refFieldCls}
                            />
                          </>
                        )}
                        {newItemRefType === ReferenceType.CUSTOM && (
                          <>
                            <input
                              value={newItemCustomLabel}
                              onChange={(e) => setNewItemCustomLabel(e.target.value)}
                              placeholder="Type label"
                              className={refFieldCls}
                            />
                            <div>
                              <input
                                value={newItemCustomValue}
                                onChange={(e) => setNewItemCustomValue(e.target.value)}
                                placeholder="Value"
                                aria-invalid={!!customValueError}
                                className={customValueError ? refFieldErrCls : refFieldCls}
                              />
                              {customValueError && <p className="mt-1 text-xs text-red-400">{customValueError}</p>}
                            </div>
                          </>
                        )}
                      </div>
                      <div className="space-y-2">
                        <p className="text-xs text-zinc-500">
                          Attributes (optional): extra facts about the item, such as a checksum or a source.
                        </p>
                        {newItemAttrs.map((attr, i) => (
                          <div key={i}>
                            <div className="flex items-start gap-2">
                              <input
                                value={attr.key}
                                onChange={(e) =>
                                  setNewItemAttrs((prev) => prev.map((a, j) => (j === i ? { ...a, key: e.target.value } : a)))
                                }
                                placeholder="Name"
                                aria-label={`Attribute ${i + 1} name`}
                                aria-invalid={!!attrErrors[i]}
                                className={`${attrErrors[i] ? refFieldErrCls : refFieldCls} sm:w-2/5`}
                              />
                              <input
                                value={attr.value}
                                onChange={(e) =>
                                  setNewItemAttrs((prev) => prev.map((a, j) => (j === i ? { ...a, value: e.target.value } : a)))
                                }
                                placeholder="Value"
                                aria-label={`Attribute ${i + 1} value`}
                                aria-invalid={!!attrErrors[i]}
                                className={attrErrors[i] ? refFieldErrCls : refFieldCls}
                              />
                              <button
                                type="button"
                                onClick={() => setNewItemAttrs((prev) => prev.filter((_, j) => j !== i))}
                                aria-label={`Remove attribute ${i + 1}`}
                                className="shrink-0 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200"
                              >
                                Remove
                              </button>
                            </div>
                            {attrErrors[i] && <p className="mt-1 text-xs text-red-400">{attrErrors[i]}</p>}
                          </div>
                        ))}
                        {newItemAttrs.length < attrLimits.count - customExtraCount && (
                          <button
                            type="button"
                            onClick={() => setNewItemAttrs((prev) => [...prev, { key: "", value: "" }])}
                            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
                          >
                            Add attribute
                          </button>
                        )}
                      </div>
                      <ContentLicenseNotice what="What you write about this item (not the work it points to)" />
                      <button
                        onClick={handleAddItem}
                        disabled={!newItemTitle.trim() || !isRefReady() || itemHasDataUri || itemAttrsInvalid || actionLoading === "add-item"}
                        className="sd-btn-crystal w-full px-4 py-2.5"
                      >
                        {editingItem
                          ? actionLoading === "add-item" ? "Saving..." : "Save changes"
                          : actionLoading === "add-item" ? "Adding..." : "Add"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {visibleItems.length === 0 ? (
              <div className="sd-hull-tile rounded-xl p-8 text-center">
                <p className="text-zinc-400">No items in this collection</p>
              </div>
            ) : (
              <div className="space-y-2">
                {visibleItems.map((item) => (
                  <div key={item.id} className="sd-hull-tile rounded-xl">
                    <button
                      onClick={() => setExpandedItem(expandedItem === item.id ? null : item.id)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.image_uri && (
                          <div className="relative h-10 w-10 shrink-0 rounded-lg bg-zinc-800 overflow-hidden">
                            {loadedImages.has(item.id) ? (
                              /* A blob URL of the hash-checked bytes; `unoptimized` */
                              /* keeps Next's image optimizer out of it. */
                              <Image
                                src={loadedImages.get(item.id)!}
                                alt=""
                                fill
                                sizes="40px"
                                unoptimized
                                className="object-cover"
                              />
                            ) : (
                              <svg
                                className="absolute inset-0 m-auto h-5 w-5 text-zinc-600"
                                aria-label="Image not loaded"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={1.5}
                              >
                                <rect x="3" y="5" width="18" height="14" rx="2" />
                                <circle cx="9" cy="10" r="1.5" />
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 16l-5-5-8 8" />
                              </svg>
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium text-zinc-200">
                            {item.status === ItemStatus.HIDDEN && (
                              <span className="mr-1.5 rounded-full bg-red-900/40 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-red-400">
                                Hidden
                              </span>
                            )}
                            {item.title || `Item #${item.id}`}
                          </span>
                          {item.description && (
                            <span className="block truncate text-xs text-zinc-500">{item.description}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.reference_type === ReferenceType.LINK && item.link?.uri && linkHostname(item.link.uri) && (
                          <span className="hidden sm:inline rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-indigo-400">
                            {linkHostname(item.link.uri)}
                          </span>
                        )}
                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
                          {REFERENCE_TYPE_LABELS[item.reference_type] || item.reference_type}
                        </span>
                        <svg
                          className={`h-4 w-4 text-zinc-500 transition-transform ${expandedItem === item.id ? "rotate-180" : ""}`}
                          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </button>

                    {expandedItem === item.id && (
                      <div className="border-t border-zinc-800 px-4 py-3">
                        {/* The item's image at a size worth looking at, with the
                            refresh symbol in its corner (an https:// image on
                            another host can change). Before it loads, the bar
                            and the symbol beside it. */}
                        {item.image_uri &&
                          (() => {
                            const uri = item.image_uri;
                            const forget = () =>
                              setLoadedImages((prev) => {
                                const next = new Map(prev);
                                next.delete(item.id);
                                return next;
                              });
                            const blob = loadedImages.get(item.id);
                            return blob ? (
                              <div className="mb-3">
                                <span className="relative inline-block max-w-full overflow-hidden rounded-lg align-top">
                                  {/* A blob URL of the hash-checked bytes: nothing for next/image to optimise. */}
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={blob} alt={item.title || ""} className="block max-h-96 max-w-full" />
                                  <CopyImageAddress uri={uri} besideRescan />
                                  <RescanButton overlay uri={uri} onChanged={forget} />
                                </span>
                              </div>
                            ) : (
                              <div className="mb-3">
                                <ImageLoadBar
                                  uri={uri}
                                  onLoaded={(url) => setLoadedImages((prev) => new Map(prev).set(item.id, url))}
                                />
                                <RescanButton uri={uri} onChanged={forget} />
                              </div>
                            );
                          })()}
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                          <div>
                            <dt className="text-xs text-zinc-500">Added by</dt>
                            <dd className="font-mono text-xs text-zinc-300"><CopyableAddress address={item.added_by} /></dd>
                          </div>
                          {item.added_at && (
                            <div>
                              <dt className="text-xs text-zinc-500">Added</dt>
                              <dd className="text-zinc-300"><BlockTime height={item.added_at} relative /></dd>
                            </div>
                          )}
                          <div>
                            <dt className="text-xs text-zinc-500">Position</dt>
                            <dd className="text-zinc-300">{item.position}</dd>
                          </div>
                          {item.link?.uri && (
                            <div className="col-span-2">
                              <dt className="text-xs text-zinc-500">Link</dt>
                              <dd className="truncate text-xs">
                                <ScannedLink
                                  uri={item.link.uri}
                                  contentHash={item.link.content_hash}
                                  className="text-indigo-400 hover:text-indigo-300 hover:underline"
                                />
                              </dd>
                            </div>
                          )}
                        </dl>
                        {item.reference_type === ReferenceType.ON_CHAIN && item.on_chain && (
                          <OnChainReferencePanel reference={item.on_chain} />
                        )}
                        {item.attributes?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {item.attributes.map((attr, i) => (
                              <span key={i} className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
                                {attr.key}: {attr.value}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
                          {canWrite && !collection.encrypted && item.status !== ItemStatus.HIDDEN && (
                            <button
                              onClick={() => startEditItem(item)}
                              disabled={actionLoading === "add-item"}
                              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100 disabled:opacity-50"
                            >
                              Edit item
                            </button>
                          )}
                          {canWrite && (
                            <button
                              onClick={() => handleRemoveItem(item.id)}
                              disabled={actionLoading === `remove-${item.id}`}
                              className="rounded-lg border border-red-800/50 px-3 py-1.5 text-xs text-red-400 transition-colors hover:border-red-700 hover:bg-red-900/20 disabled:opacity-50"
                            >
                              {actionLoading === `remove-${item.id}` ? "Removing..." : "Remove item"}
                            </button>
                          )}
                          {!isOwner && !cannotUpvote && (
                            <button
                              onClick={() => openFlagForm(FlagTargetType.ITEM, item.id, "flag")}
                              disabled={!!actionLoading}
                              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-amber-700/60 hover:text-amber-400 disabled:opacity-50"
                            >
                              Flag
                            </button>
                          )}
                          {canHideContent && (
                            <button
                              onClick={() => openFlagForm(FlagTargetType.ITEM, item.id, "hide")}
                              disabled={!!actionLoading}
                              className="rounded-lg border border-red-800/50 px-3 py-1.5 text-xs text-red-400 transition-colors hover:border-red-700 hover:bg-red-900/20 disabled:opacity-50"
                            >
                              Hide
                            </button>
                          )}
                        </div>
                        {renderFlagForm(FlagTargetType.ITEM, item.id)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collaborators tab */}
        {tab === "collaborators" && (
          <div>
            {canManageCollabs && (
              <div className="mb-4">
                {!showAddCollab ? (
                  <button
                    onClick={() => setShowAddCollab(true)}
                    className="sd-btn-crystal px-4 py-2"
                  >
                    Add collaborator
                  </button>
                ) : (
                  <div className="sd-hull-tile rounded-xl p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">Add collaborator</h3>
                      <button
                        type="button"
                        onClick={() => setShowAddCollab(false)}
                        className="sd-btn sd-btn-secondary"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="space-y-3">
                      <input
                        value={newCollabAddress}
                        onChange={(e) => setNewCollabAddress(e.target.value)}
                        placeholder="Address (sprkdrm1...)"
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
                      />
                      <select
                        value={newCollabRole}
                        onChange={(e) => setNewCollabRole(e.target.value)}
                        className="sd-select"
                      >
                        <option value={CollaboratorRole.EDITOR}>Editor</option>
                        {/* Only the owner may grant ADMIN (chain ErrAdminOnlyOwner). */}
                        <option value={CollaboratorRole.ADMIN} disabled={!isOwner}>
                          Admin{!isOwner ? " (owner only)" : ""}
                        </option>
                      </select>
                      <button
                        onClick={handleAddCollaborator}
                        disabled={!newCollabAddress.trim() || actionLoading === "add-collab"}
                        className="sd-btn-crystal w-full px-4 py-2.5"
                      >
                        {actionLoading === "add-collab" ? "Adding..." : "Add"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {collaborators.length === 0 ? (
              <div className="sd-hull-tile rounded-xl p-8 text-center">
                <p className="text-zinc-400">No collaborators</p>
              </div>
            ) : (
              <div className="space-y-2">
                {collaborators.map((c) => {
                  const isSelf = isMine(c.address);
                  const targetIsAdmin = c.role === CollaboratorRole.ADMIN;
                  // Owner removes anyone; ADMIN removes non-admins; anyone may
                  // self-remove (mirrors RemoveCollaborator gating).
                  const canRemove = isSelf || isOwner || (isAdminCollab && !targetIsAdmin);
                  // Owner edits any role; ADMIN edits non-admin collaborators'
                  // roles. The ADMIN option itself stays owner-only.
                  const canEditRole =
                    canManageCollabs && !isSelf && (isOwner || !targetIsAdmin);
                  const busy = actionLoading === `remove-collab-${c.address}` || actionLoading === `role-${c.address}`;
                  return (
                    <div key={c.address} className="flex flex-wrap items-center justify-between gap-2 sd-hull-tile rounded-xl px-4 py-3">
                      <div className="flex items-center gap-3">
                        <CopyableAddress className="font-mono text-sm text-zinc-300" address={c.address} resolveName />
                        {canEditRole ? (
                          <select
                            value={c.role}
                            onChange={(e) => handleUpdateCollaboratorRole(c.address, e.target.value)}
                            disabled={busy}
                            className="sd-select !py-1 text-xs"
                            title="Change collaborator role"
                          >
                            <option value={CollaboratorRole.EDITOR}>Editor</option>
                            <option value={CollaboratorRole.ADMIN} disabled={!isOwner}>
                              Admin{!isOwner ? " (owner only)" : ""}
                            </option>
                          </select>
                        ) : (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            targetIsAdmin ? "bg-amber-500/15 text-amber-400" : "bg-blue-500/15 text-blue-400"
                          }`}>
                            {COLLABORATOR_ROLE_LABELS[c.role] || c.role}
                          </span>
                        )}
                        {isSelf && <span className="text-[10px] text-zinc-500">you</span>}
                      </div>
                      <div className="flex items-center gap-3">
                        {c.added_at && <span className="text-xs text-zinc-500"><BlockTime height={c.added_at} relative /></span>}
                        {canRemove && (
                          <button
                            onClick={() => handleRemoveCollaborator(c.address)}
                            disabled={busy}
                            className="text-xs text-red-400 hover:text-red-300 disabled:opacity-50"
                          >
                            {actionLoading === `remove-collab-${c.address}` ? "..." : isSelf ? "Leave" : "Remove"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Curation tab */}
        {tab === "curation" && (
          <div className="space-y-4">
            {/* Curator review form — chain gates on a bonded curator role,
                min trust/age, and the collection being active with community
                feedback enabled; we surface the action to eligible curators and
                let the broadcast carry the precise error otherwise. */}
            {isCurator && isCollectionActive && (
              <div className="sd-hull-tile rounded-xl p-4">
                {!showRateForm ? (
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-zinc-300">Submit a curation verdict on this collection.</p>
                    <button onClick={() => setShowRateForm(true)} className="sd-btn-crystal px-4 py-2">
                      Rate collection
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">Curation review</h3>
                      <button type="button" onClick={() => setShowRateForm(false)} className="sd-btn sd-btn-secondary">Cancel</button>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setRateVerdict(CurationVerdict.UP)}
                        className={`flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                          rateVerdict === CurationVerdict.UP
                            ? "border-emerald-600 bg-emerald-900/20 text-emerald-300"
                            : "border-zinc-700 text-zinc-400 hover:border-zinc-600"
                        }`}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        onClick={() => setRateVerdict(CurationVerdict.DOWN)}
                        className={`flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                          rateVerdict === CurationVerdict.DOWN
                            ? "border-red-600 bg-red-900/20 text-red-300"
                            : "border-zinc-700 text-zinc-400 hover:border-zinc-600"
                        }`}
                      >
                        Down
                      </button>
                    </div>
                    <input
                      value={rateTags}
                      onChange={(e) => setRateTags(e.target.value)}
                      placeholder="Tags (comma separated, optional)"
                      className={refFieldCls}
                    />
                    <textarea
                      value={rateComment}
                      onChange={(e) => setRateComment(e.target.value)}
                      placeholder="Comment (optional)"
                      rows={2}
                      className={refFieldCls}
                    />
                    <button
                      onClick={handleRate}
                      disabled={actionLoading === "rate"}
                      className="sd-btn-crystal w-full px-4 py-2.5"
                    >
                      {actionLoading === "rate" ? "Submitting..." : "Submit review"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === "curation" && (
              <ActionBanner message={actionError} onDismiss={clearError} />
            )}

            {curation ? (
              <div className="sd-hull-tile rounded-xl p-5">
                <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-zinc-500">Up reviews</p>
                    <p className="text-lg font-semibold text-emerald-400">{curation.up_count}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-500">Down reviews</p>
                    <p className="text-lg font-semibold text-red-400">{curation.down_count}</p>
                  </div>
                  {curation.last_reviewed_at && (
                    <div>
                      <p className="text-xs text-zinc-500">Last review</p>
                      <p className="text-zinc-300"><BlockTime height={curation.last_reviewed_at} relative /></p>
                    </div>
                  )}
                </div>
                {curation.top_tags?.length > 0 && (
                  <div className="mt-3 border-t border-zinc-800 pt-3">
                    <p className="text-xs font-medium text-zinc-500">Top tags</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {curation.top_tags.map((t) => (
                        <span key={t.tag} className="rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs text-indigo-400">
                          {t.tag}: {t.count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="sd-hull-tile rounded-xl p-8 text-center">
                <p className="text-zinc-400">No curation data yet</p>
              </div>
            )}

            {/* Individual curator reviews. Any member (except the review's own
                curator) can challenge one, locking a DREAM deposit. */}
            {reviews.length > 0 && (
              <div className="sd-hull-tile rounded-xl p-5">
                <h3 className="mb-3 text-sm font-semibold text-zinc-300">Reviews</h3>
                <ul className="space-y-2">
                  {reviews.map((r) => {
                    const ownReview = isMine(r.curator);
                    return (
                      <li key={r.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                r.verdict === CurationVerdict.UP
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : "bg-red-500/15 text-red-400"
                              }`}>
                                {CURATION_VERDICT_LABELS[r.verdict] || r.verdict}
                              </span>
                              <CopyableAddress className="font-mono text-xs text-zinc-400" address={r.curator} nested resolveName />
                              {r.challenged && (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                                  {r.overturned ? "Overturned" : "Challenged"}
                                </span>
                              )}
                            </div>
                            {r.comment && <p className="mt-0.5 text-xs text-zinc-400">{r.comment}</p>}
                            {r.tags?.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {r.tags.map((t) => (
                                  <span key={t} className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">{t}</span>
                                ))}
                              </div>
                            )}
                            {r.created_at && <p className="mt-0.5 text-[10px] text-zinc-600"><BlockTime height={r.created_at} relative /></p>}
                          </div>
                          {!ownReview && !r.challenged && !cannotUpvote && (
                            <button
                              type="button"
                              onClick={() => setChallengeReviewId(challengeReviewId === r.id ? null : r.id)}
                              className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-amber-700/60 hover:text-amber-400"
                            >
                              {challengeReviewId === r.id ? "Cancel" : "Challenge"}
                            </button>
                          )}
                        </div>
                        {challengeReviewId === r.id && (
                          <div className="mt-2 space-y-2 border-t border-zinc-800 pt-2">
                            <input
                              value={challengeReason}
                              onChange={(e) => setChallengeReason(e.target.value)}
                              placeholder="Why is this review wrong?"
                              className={refFieldCls}
                            />
                            <button
                              type="button"
                              onClick={() => handleChallenge(r.id)}
                              disabled={!challengeReason.trim() || actionLoading === `challenge-${r.id}`}
                              className="rounded-lg border border-amber-700/50 px-3 py-1.5 text-xs text-amber-400 transition-colors hover:bg-amber-900/20 disabled:opacity-50"
                            >
                              {actionLoading === `challenge-${r.id}` ? "Challenging…" : "Submit challenge (locks deposit)"}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
