// REST API client for blog and commons module LCD endpoints.

import { defaults } from "./chain";
import type { ContentLicense } from "@/types/contentLicense";
import { FALLBACK_CONTENT_LICENSE } from "@/lib/contentLicense";
import { cachedFetch, invalidate, invalidateAll } from "./queryCache";
import { ApiError, errorMessage, isMissingEndpoint, isNodeUnreachable } from "./errors";
import { reportChainReachable, reportChainUnreachable } from "./chainStatus";
import type {
  ListPostResponse,
  ShowPostResponse,
  ShowReplyResponse,
  ListRepliesResponse,
  ReactionCountsResponse,
  UserReactionResponse,
  ListPostsByCreatorResponse,
  Post,
  ListReactionsResponse,
  ListReactionsByCreatorResponse,
  ListExpiringContentResponse,
  ParamsResponse,
  PaginationRequest,
} from "@/types/blog";
import type {
  ListGroupsResponse,
  GetCouncilMembersResponse,
  GetPolicyPermissionsResponse,
  GetProposalResponse,
  ListProposalsResponse,
  ListCategoryResponse,
  CommonsParamsResponse,
  GetPollResponse,
  ListPollsResponse,
  GetPollVotesResponse,
  VoterTreeResponse,
} from "@/types/commons";
import type {
  ListGovProposalsResponse,
  GetGovProposalResponse,
  ListGovVotesResponse,
  GetGovTallyResponse,
  GetGovParamsResponse,
  GetGovTallyRecordResponse,
  GovTallyRecord,
  ListGovDepositsResponse,
} from "@/types/gov";
import type {
  GetSessionResponse,
  SessionsByGranterResponse,
  SessionsByGranteeResponse,
  AllowedMsgTypesResponse,
  SessionParamsResponse,
  GetGrantResponse,
  GrantsResponse,
  GrantType,
  AllowedGrantersResponse,
} from "@/types/session";
import type {
  GetCollectionResponse,
  ListCollectionsResponse,
  GetItemResponse,
  ListItemsResponse,
  ListCollaboratorsResponse,
  GetCuratorActivityResponse,
  GetCurationSummaryResponse,
  ListCurationReviewsResponse,
  ListCurationReviewsByCuratorResponse,
  GetSponsorshipRequestResponse,
  ListSponsorshipRequestsResponse,
  GetEndorsementResponse,
  CollectionConvictionResponse,
  CollectParamsResponse,
  GetCollectionFlagResponse,
  ListFlaggedContentResponse,
  GetHideRecordResponse,
  ListHideRecordsByTargetResponse,
  ListHideRecordsBySentinelResponse,
} from "@/types/collect";
import type {
  ShieldedOpsResponse,
  ShieldEpochResponse,
  TrustTreeLeaf,
  TrustTreeResponse,
  VerificationKeyResponse,
} from "@/types/shield";
import type {
  RepMember,
  GetMemberResponse,
  ListMemberResponse,
  MembersByTrustLevelResponse,
  GetProjectResponse,
  ListProjectResponse,
  GetInitiativeResponse,
  ListInitiativeResponse,
  InitiativesByProjectResponse,
  AvailableInitiativesResponse,
  InitiativesByAssigneeResponse,
  InitiativesByCreatorResponse,
  InitiativeConvictionResponse,
  InitiativeReviewsResponse,
  GetChallengeResponse,
  ListChallengeResponse,
  ChallengesByInitiativeResponse,
  ReviewBountyResponse,
  InitiativeBountyResponse,
  InitiativeSponsorshipResponse,
  EscalatedReviewsResponse,
  RoleRewardPoolsResponse,
  RoleActivityResponse,
  JuryReviewsByJurorResponse,
  ProjectsByCreatorResponse,
  ProjectsByAdminResponse,
  InitiativesOfferedToResponse,
  ContentRepResponse,
  ProjectsByCouncilResponse,
  GetStakeResponse,
  StakesByStakerResponse,
  StakesByTargetResponse,
  ContentConvictionResponse,
  StakePoolResponse,
  PendingStakeRewardsResponse,
  AuthorBondResponse,
  AuthorBondsByTypeResponse,
  ContentChallenge,
  ContentChallengesByTargetResponse,
  GetInvitationResponse,
  InvitationsByInviterResponse,
  ListInvitationResponse,
  RepParamsResponse,
  RequiredInvitationStakeResponse,
  ListTagResponse,
  TagExistsResponse,
  GetTagBudgetResponse,
  ListTagBudgetResponse,
  TagBudgetAwardsResponse,
  AliasesResponse,
  CanonicalResponse,
  MemberMigration,
  MemberMigrationResponse,
  MemberMigrationsResponse,
  RecoveryCommit,
  RecoveryCommitmentSet,
  RecoveryCommitmentsResponse,
} from "@/types/rep";
import { MIGRATION_STATUS_NUMBER } from "@/types/rep";
import type {
  NameParamsResponse,
  ResolveResponse,
  ReverseResolveResponse,
  ListNamesResponse,
  ListTargetsResponse,
  GetDisputeResponse,
  GetOwnerInfoResponse,
  ListDisputeResponse,
} from "@/types/name";
import type {
  CurrentSeasonResponse,
  SeasonStatsResponse,
  GetMemberProfileResponse,
  ListAchievementsResponse,
  ListTitlesResponse,
  ListQuestResponse,
  ListMemberQuestProgressResponse,
  SeasonParamsResponse,
  ListGuildResponse,
  GetGuildResponse,
  ListGuildMembershipResponse,
  GetGuildMembershipResponse,
  ListGuildInviteResponse,
  ListNominationsResponse,
  ListNominationSupportersResponse,
  ProfileResponse,
  ListRetroRewardHistoryResponse,
} from "@/types/season";
import type {
  GetPostResponse as ForumGetPostResponse,
  ListPostResponse as ForumListPostResponse,
  PostsResponse,
  ThreadResponse,
  UserPostsResponse,
  GetBountyResponse,
  ListBountyResponse,
  BountyByThreadResponse,
  GetThreadMetadataResponse,
  ThreadFollowersResponse,
  UserFollowedThreadsResponse,
  IsFollowingThreadResponse,
  ThreadFollowCountResponse,
  GetPostFlagResponse,
  AllPostFlagResponse,
  FlagReviewQueueResponse,
  ForumStatusResponse,
  ForumParamsResponse,
  PinnedPostsResponse,
  ForumPost,
  LockedThreadsResponse,
  TopPostsResponse,
  GetSentinelActivityResponse,
  MemberStandingResponse,
  ListHideRecordsResponse,
  ForumPollResponse,
  ForumPollsResponse,
  ForumPollVotesResponse,
  ForumPollVoteResponse,
  DiscussionsResponse,
} from "@/types/forum";
import type {
  IbcChannelClientStateResponse,
  IbcChannelsResponse,
  IbcClientStatusResponse,
} from "@/types/ibc";
import type {
  BondedRoleResponse,
  BondedRolesByTypeResponse,
  BondedRoleConfigResponse,
  RoleTypeValue,
} from "@/types/rep";
import type {
  GetContributionResponse,
  ListContributionsResponse,
  GetTrancheResponse,
  GetTrancheTallyResponse,
  ListTrancheStakesResponse,
  GetStakeDetailResponse,
  ListStakesByStakerResponse,
  ListVotesByVoterResponse,
  RevealParamsResponse,
} from "@/types/reveal";
import type {
  GetMarketResponse,
  ListMarketResponse,
  GetMarketPriceResponse,
  FutarchyParamsResponse,
} from "@/types/futarchy";
import type {
  ListPeersResponse,
  ListBridgeOperatorsResponse,
  ListFederatedContentResponse,
  ListIdentityLinksResponse,
  ListOutboundAttestationsResponse,
  GetPeerPolicyResponse,
  FederationParamsResponse,
  VerifierActivityResponse,
  OperatorRewardPoolResponse,
  PendingIdentityChallenge,
} from "@/types/federation";
import type {
  ListValidatorsResponse,
  ListDelegationsResponse,
  ListUnbondingsResponse,
  DelegatorRewardsResponse,
  StakingPoolResponse,
  StakingParamsResponse,
  BankBalanceResponse,
  ValidatorStatus,
} from "@/types/staking";
import type {
  QueryOperatorResponse,
  QueryOperatorsResponse,
  QueryServiceTypeResponse,
  QueryServiceTypesResponse,
  QueryReportResponse,
  QueryReportsByOperatorResponse,
  QueryCheckpointResponse,
  QueryCheckpointsByServiceTypeResponse,
} from "@/types/service";
import type {
  QueryChainIdentityResponse,
  QueryBondDenomResponse,
  QueryDreamDenomResponse,
} from "@/types/identity";

// In the browser, route through our Next.js proxy to avoid CORS issues.
// On the server (the RSS feed, the content-scan verdict index), call the LCD
// endpoint directly. The runtime LCD_ENDPOINT wins there, as in the proxy, so
// both read the same node. No filter sits in this path: scanner verdicts are
// applied client-side (lib/contentScan, docs/content-scanning.md §6).
const BASE =
  typeof window !== "undefined"
    ? "/api/lcd"
    : process.env.LCD_ENDPOINT || defaults.lcdEndpoint;

function paginationParams(p?: PaginationRequest): URLSearchParams {
  const params = new URLSearchParams();
  if (!p) return params;
  if (p.key) params.set("pagination.key", p.key);
  if (p.limit) params.set("pagination.limit", p.limit);
  if (p.countTotal) params.set("pagination.count_total", "true");
  if (p.reverse) params.set("pagination.reverse", "true");
  return params;
}

// ---- Archive mode --------------------------------------------------------
//
// When an ArchiveSource is set, every get<T>() returns the recorded JSON for
// that LCD path instead of hitting the live LCD. The snapshot script records
// each list endpoint with all pages already merged into a single response
// (next_key=""), so we deliberately ignore pagination.* params when looking
// up the archive key — any UI pagination request resolves to the one
// pre-merged file for that endpoint.

export interface ArchiveSource {
  fetch(path: string, qs: string | null): Promise<Response>;
}

let archiveSource: ArchiveSource | null = null;

export function setArchiveSource(source: ArchiveSource | null): void {
  archiveSource = source;
  // Never serve snapshot data on live pages or vice versa.
  invalidateAll();
}

export function isArchiveModeActive(): boolean {
  return archiveSource !== null;
}

export class ArchiveMissingEndpoint extends Error {
  constructor(public path: string, public qs: string | null) {
    super(`Archive missing endpoint: ${path}${qs ? `?${qs}` : ""}`);
    this.name = "ArchiveMissingEndpoint";
  }
}

export function archiveKey(path: string, qs: string | null): string {
  const trimmed = path.startsWith("/") ? path.slice(1) : path;
  if (!qs) return `${trimmed}.json`;
  const stripped = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(qs)) {
    // sort_by is server-side ordering, like pagination a view concern: the
    // snapshot records one pre-merged file per endpoint, so sorted requests
    // resolve to it too (archive mode serves store order regardless of sort).
    // exclude_profile_bios is a feed filter of the same kind; callers also
    // drop Post.profile_bio themselves.
    if (!k.startsWith("pagination.") && k !== "sort_by" && k !== "exclude_profile_bios") stripped.append(k, v);
  }
  stripped.sort();
  const remaining = stripped.toString();
  if (!remaining) return `${trimmed}.json`;
  return `${trimmed}__qs__${encodeURIComponent(remaining)}.json`;
}

// Hard ceiling on a single LCD request. A sentry that accepts the connection
// but never responds (node mid-restart, VPN drop) would otherwise leave the
// fetch promise pending forever, wedging any caller that gates rendering on it
// (e.g. ProjectList's loading skeleton). On timeout we reject so the caller's
// existing .catch()/error paths run instead of hanging.
const REQUEST_TIMEOUT_MS = 15_000;

// Build the ApiError for a non-2xx response. The body is only mined for a
// server-written reason when it parses as JSON: a node behind a proxy answers
// an outage with an HTML error page, and that markup must never reach a
// component (see lib/errors.ts).
async function failure(res: Response, path: string): Promise<ApiError> {
  const raw = await res.text().catch(() => "");
  let detail: string | undefined;
  try {
    const body = JSON.parse(raw);
    const candidate = body?.message ?? body?.error ?? body?.details;
    if (typeof candidate === "string" && candidate) detail = candidate;
  } catch {
    // Non-JSON body: a gateway page, not something the node wrote. Drop it.
  }
  return new ApiError(res.status, path, `LCD request failed with ${res.status}`, detail);
}

async function get<T>(
  path: string,
  params?: URLSearchParams,
  atHeight?: number
): Promise<T> {
  try {
    const value = await fetchJson<T>(path, params, atHeight);
    // The node answered, so it is up whatever else is failing.
    reportChainReachable();
    return value;
  } catch (err) {
    if (isNodeUnreachable(err)) reportChainUnreachable();
    // A 404 or a module-level error still came back from the node.
    else if (err instanceof ApiError) reportChainReachable();
    throw err;
  }
}

// The shared LCD read and pagination encoder, for module clients kept in their
// own file (lib/artifactApi.ts).
export { get as lcdGet, paginationParams };

/**
 * Read an LCD path as the chain held it once block `height` was committed.
 * The node only answers for heights it has not pruned, so callers must treat
 * a rejection as "that state is gone", not as an outage. Never cached here:
 * past state is immutable, so the callers in lib/chainHistory cache it.
 */
export function lcdGetAtHeight<T>(path: string, height: number): Promise<T> {
  return get<T>(path, undefined, height);
}

async function fetchJson<T>(
  path: string,
  params?: URLSearchParams,
  atHeight?: number
): Promise<T> {
  const qs = params?.toString() || null;
  // A snapshot records one moment, so it has no past state to answer from.
  if (archiveSource && atHeight !== undefined) {
    throw new ArchiveMissingEndpoint(path, qs);
  }
  if (archiveSource) {
    const res = await archiveSource.fetch(path, qs);
    if (!res.ok) throw new ArchiveMissingEndpoint(path, qs);
    return res.json();
  }
  const url = `${BASE}${path}${qs ? `?${qs}` : ""}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    // no-store keeps Next's server-side data cache from holding a response;
    // lib/queryCache.ts does the client-side caching.
    res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers:
        atHeight !== undefined
          ? { "x-cosmos-block-height": String(atHeight) }
          : undefined,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new ApiError(0, path, `LCD request timed out after ${REQUEST_TIMEOUT_MS}ms`);
    }
    // DNS failure, refused connection, CORS: no response to classify by status.
    throw new ApiError(0, path, "Could not reach the chain node", errorMessage(err) || undefined);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw await failure(res, path);
  try {
    return await res.json();
  } catch {
    // 200 with a body that isn't JSON means something between us and the node
    // answered in its place.
    throw new ApiError(res.status, path, "The chain node returned an unreadable response");
  }
}

/** Options shared by the blog post list queries. */
export interface PostListOptions {
  /**
   * Leave out posts a member's profile names as their bio (Post.profile_bio,
   * chain v1.1.3). The chain filters after it cuts the page, so a page can
   * come back short or empty while more follow: page on next_key, never on
   * the page length. Older nodes ignore the parameter.
   */
  excludeProfileBios?: boolean;
}

function postListParams(pagination?: PaginationRequest, opts?: PostListOptions): URLSearchParams {
  const params = paginationParams(pagination);
  if (opts?.excludeProfileBios) params.set("exclude_profile_bios", "true");
  return params;
}

// List all posts with pagination
export async function listPosts(pagination?: PaginationRequest, opts?: PostListOptions): Promise<ListPostResponse> {
  return cachedFetch(
    `posts|list|${pagination?.limit ?? ""}|${pagination?.reverse ? 1 : 0}|${pagination?.key ?? ""}|${opts?.excludeProfileBios ? "nobio" : ""}`,
    () =>
      get<ListPostResponse>(
        "/sparkdream/blog/v1/list_post",
        postListParams(pagination, opts)
      ),
    { ttl: 30_000, swr: true }
  );
}

// Get a single post by ID
export async function getPost(id: string): Promise<ShowPostResponse> {
  return cachedFetch(
    `post|${id}|`,
    () => get<ShowPostResponse>(`/sparkdream/blog/v1/show_post/${id}`),
    { ttl: 30_000, swr: true }
  );
}

// Full bodies of media-labelled records (docs/content-scanning.md §3.4). List
// and show queries return the body as "" whenever media_flags != 0; these
// return it with the body_hash to check it against. Callers go through
// lib/contentScan/body.ts, which fetches only once verdicts allow and verifies
// the hash. bytes fields (body_hash, content_hash) arrive base64.
export interface RecordBodyResponse {
  body: string;
  content_type?: string;
  media_flags?: number;
  body_hash?: string;
}

export async function getPostBody(id: string): Promise<RecordBodyResponse> {
  return cachedFetch(
    `postBody|${id}|`,
    () => get<RecordBodyResponse>(`/sparkdream/blog/v1/post_body/${encodeURIComponent(id)}`),
    { ttl: 30_000 }
  );
}

export async function getReplyBody(id: string): Promise<RecordBodyResponse> {
  return cachedFetch(
    `replyBody|${id}|`,
    () => get<RecordBodyResponse>(`/sparkdream/blog/v1/reply_body/${encodeURIComponent(id)}`),
    { ttl: 30_000 }
  );
}

export async function getForumPostContent(postId: string): Promise<RecordBodyResponse> {
  return cachedFetch(
    `forumPostContent|${postId}|`,
    async () => {
      const res = await get<{ content: string; content_type?: string; media_flags?: number; body_hash?: string }>(
        `/sparkdream/forum/v1/post_content/${encodeURIComponent(postId)}`
      );
      return { ...res, body: res.content ?? "" };
    },
    { ttl: 30_000 }
  );
}

export async function getFederatedContentBody(
  id: string
): Promise<{ body: string; media_flags?: number; content_hash?: string }> {
  return cachedFetch(
    `federatedContentBody|${id}|`,
    () =>
      get<{ body: string; media_flags?: number; content_hash?: string }>(
        `/sparkdream/federation/v1/federated_content_body/${encodeURIComponent(id)}`
      ),
    { ttl: 30_000 }
  );
}

// List replies for a post
export async function listReplies(
  postId: string,
  pagination?: PaginationRequest
): Promise<ListRepliesResponse> {
  return cachedFetch(
    `replies|${postId}|${pagination?.limit ?? ""}|${pagination?.key ?? ""}`,
    () =>
      get<ListRepliesResponse>(
        `/sparkdream/blog/v1/list_replies/${postId}`,
        paginationParams(pagination)
      ),
    { ttl: 30_000, swr: true }
  );
}

// Get reaction counts for a post or reply
export async function getReactionCounts(
  postId: string,
  replyId: string = "0"
): Promise<ReactionCountsResponse> {
  const params = new URLSearchParams();
  if (replyId !== "0") params.set("reply_id", replyId);
  return cachedFetch(
    `reactions|${postId}|${replyId}|`,
    () =>
      get<ReactionCountsResponse>(
        `/sparkdream/blog/v1/reaction_counts/${postId}`,
        params.toString() ? params : undefined
      ),
    { ttl: 30_000, swr: true }
  );
}

// Get the current user's reaction on a post or reply
export async function getUserReaction(
  creator: string,
  postId: string,
  replyId: string = "0"
): Promise<UserReactionResponse> {
  const params = new URLSearchParams();
  if (replyId !== "0") params.set("reply_id", replyId);
  // Address last so invalidateReactions() can clear all addresses by prefix.
  return cachedFetch(
    `userReaction|${postId}|${replyId}|${creator}`,
    () =>
      get<UserReactionResponse>(
        `/sparkdream/blog/v1/user_reaction/${creator}/${postId}`,
        params.toString() ? params : undefined
      ),
    { ttl: 60_000, swr: true }
  );
}

// List posts by a specific creator
export async function listPostsByCreator(
  creator: string,
  pagination?: PaginationRequest,
  opts?: PostListOptions
): Promise<ListPostsByCreatorResponse> {
  return cachedFetch(
    `postsByCreator|${creator}|${pagination?.limit ?? ""}|${pagination?.reverse ? 1 : 0}|${pagination?.key ?? ""}|${opts?.excludeProfileBios ? "nobio" : ""}`,
    () =>
      get<ListPostsByCreatorResponse>(
        `/sparkdream/blog/v1/list_posts_by_creator/${creator}`,
        postListParams(pagination, opts)
      ),
    { ttl: 30_000, swr: true }
  );
}

// List posts carrying a tag. The key sits under "posts|list|" so
// invalidatePostsLists() clears it.
export async function listPostsByTag(
  tag: string,
  pagination?: PaginationRequest,
  opts?: PostListOptions
): Promise<ListPostsByCreatorResponse> {
  return cachedFetch(
    `posts|list|tag|${tag}|${pagination?.limit ?? ""}|${pagination?.reverse ? 1 : 0}|${pagination?.key ?? ""}|${opts?.excludeProfileBios ? "nobio" : ""}`,
    () =>
      get<ListPostsByCreatorResponse>(
        `/sparkdream/blog/v1/list_posts_by_tag/${encodeURIComponent(tag)}`,
        postListParams(pagination, opts)
      ),
    { ttl: 30_000, swr: true }
  );
}

// Every pinned post, most recently pinned first, from the chain's pinned post
// index. Hidden and deleted posts are left out by the chain, so a page can
// come back short or empty while more follow: next_key alone marks the end.
// The cache key sits under "posts|list|" so invalidatePostsLists() clears it.
export async function listAllPinnedPosts(): Promise<Post[]> {
  return cachedFetch(
    "posts|list|pinned|",
    async () => {
      const posts: Post[] = [];
      let key: string | undefined;
      // Hard cap so a misbehaving LCD can't keep this paging forever.
      for (let page = 0; page < 20; page++) {
        const res = await get<ListPostsByCreatorResponse>(
          "/sparkdream/blog/v1/list_pinned_posts",
          paginationParams({ limit: "100", ...(key ? { key } : {}) })
        );
        posts.push(...(res.posts || []));
        key = res.pagination?.next_key || undefined;
        if (!key) break;
      }
      return posts;
    },
    { ttl: 30_000, swr: true }
  );
}

// ---- Cache invalidation for blog/forum mutations ---------------------------
//
// Tx handlers call these right after a successful broadcast, before their
// existing refetch, so the refetch misses the cache and reads the chain.

export function invalidatePostsLists(creator?: string): void {
  invalidate("posts|list|");
  invalidate(creator ? `postsByCreator|${creator}|` : "postsByCreator|");
}

export function invalidatePost(id: string): void {
  // Trailing delimiter so "post|1|" doesn't also match "post|12|".
  invalidate(`post|${id}|`);
}

export function invalidateReplies(postId: string): void {
  invalidate(`replies|${postId}|`);
}

export function invalidateReactions(postId: string, replyId: string = "0"): void {
  invalidate(`reactions|${postId}|${replyId}|`);
  invalidate(`userReaction|${postId}|${replyId}|`);
}

export function invalidateTags(): void {
  invalidate("tags|");
}

// Get a single reply by ID
export async function getReply(id: string): Promise<ShowReplyResponse> {
  return get<ShowReplyResponse>(`/sparkdream/blog/v1/show_reply/${id}`);
}

// List reactions for a post or reply
export async function listReactions(
  postId: string,
  replyId: string = "0",
  pagination?: PaginationRequest
): Promise<ListReactionsResponse> {
  const params = paginationParams(pagination);
  params.set("reply_id", replyId);
  return get<ListReactionsResponse>(
    `/sparkdream/blog/v1/list_reactions/${postId}`,
    params
  );
}

// List reactions by a specific creator
export async function listReactionsByCreator(
  creator: string,
  pagination?: PaginationRequest
): Promise<ListReactionsByCreatorResponse> {
  const params = paginationParams(pagination);
  return get<ListReactionsByCreatorResponse>(
    `/sparkdream/blog/v1/list_reactions_by_creator/${creator}`,
    params
  );
}

// List expiring ephemeral content
export async function listExpiringContent(
  expiresBefore: number,
  contentType?: string,
  pagination?: PaginationRequest
): Promise<ListExpiringContentResponse> {
  const params = paginationParams(pagination);
  params.set("expires_before", expiresBefore.toString());
  if (contentType) params.set("content_type", contentType);
  return get<ListExpiringContentResponse>(
    `/sparkdream/blog/v1/list_expiring_content`,
    params
  );
}

// Get blog module params
export async function getParams(): Promise<ParamsResponse> {
  return get<ParamsResponse>(`/sparkdream/blog/v1/params`);
}

// ── Commons module ──────────────────────────────────────────────────

// List all groups (councils)
export async function listGroups(): Promise<ListGroupsResponse> {
  return get<ListGroupsResponse>("/sparkdream/commons/v1/group");
}

// Get members of a specific council
export async function getCouncilMembers(
  councilName: string
): Promise<GetCouncilMembersResponse> {
  return get<GetCouncilMembersResponse>(
    `/sparkdream/commons/v1/council_members/${councilName}`
  );
}

// Get the `allowed_messages` permission list for a group's policy address —
// the chain only accepts a proposal whose inner message types are all in this
// list. Used to hide proposal-type buttons the current council/committee
// can't actually submit.
export async function getPolicyPermissions(
  policyAddress: string
): Promise<GetPolicyPermissionsResponse> {
  return get<GetPolicyPermissionsResponse>(
    `/sparkdream/commons/v1/policy_permissions/${policyAddress}`
  );
}

// Get a specific proposal by ID
export async function getProposal(
  proposalId: string
): Promise<GetProposalResponse> {
  return get<GetProposalResponse>(
    `/sparkdream/commons/v1/proposal/${proposalId}`
  );
}

// x/commons module params (currently just the proposal_fee)
export async function getCommonsParams(): Promise<CommonsParamsResponse> {
  return get<CommonsParamsResponse>("/sparkdream/commons/v1/params");
}

// List proposals with optional council filter
export async function listProposals(
  councilName?: string,
  pagination?: PaginationRequest
): Promise<ListProposalsResponse> {
  const params = paginationParams(pagination);
  if (councilName) params.set("council_name", councilName);
  return get<ListProposalsResponse>(
    "/sparkdream/commons/v1/proposals",
    params
  );
}

// Polls of a group, newest first; `status` is a PollStatus proto number (0 = any).
export async function listPolls(
  councilName?: string,
  status?: number,
  pagination?: PaginationRequest
): Promise<ListPollsResponse> {
  const params = paginationParams(pagination);
  if (councilName) params.set("council_name", councilName);
  if (status) params.set("status", status.toString());
  return get<ListPollsResponse>("/sparkdream/commons/v1/polls", params);
}

export async function getPoll(pollId: string): Promise<GetPollResponse> {
  return get<GetPollResponse>(`/sparkdream/commons/v1/poll/${pollId}`);
}

// The open votes on a poll (a secret poll has none, only tallies).
export async function getPollVotes(
  pollId: string,
  pagination?: PaginationRequest
): Promise<GetPollVotesResponse> {
  return get<GetPollVotesResponse>(
    `/sparkdream/commons/v1/poll/${pollId}/votes`,
    paginationParams(pagination)
  );
}

// A secret ballot's voter snapshot, served whole while voting is open (NotFound
// afterwards). Fetched whole on purpose: asking for one member's Merkle path
// would tell the node who is about to vote.
export async function getProposalVoterTree(proposalId: string): Promise<VoterTreeResponse> {
  return voterTree(`/sparkdream/commons/v1/proposal/${proposalId}/voter_tree`);
}

export async function getPollVoterTree(pollId: string): Promise<VoterTreeResponse> {
  return voterTree(`/sparkdream/commons/v1/poll/${pollId}/voter_tree`);
}

// The chain drops a snapshot the moment voting closes (deadline, or a
// proposal accepted early), so a 404 here means the vote just ended.
async function voterTree(path: string): Promise<VoterTreeResponse> {
  try {
    return await get<VoterTreeResponse>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) throw new Error("Voting on this ballot has closed.");
    throw err;
  }
}

// ── Session module ──────────────────────────────────────────────────

// Get a specific session by granter/grantee pair
export async function getSession(
  granter: string,
  grantee: string
): Promise<GetSessionResponse> {
  return get<GetSessionResponse>(
    `/sparkdream/session/v1/session/${granter}/${grantee}`
  );
}

// List sessions created by a granter
export async function getSessionsByGranter(
  granter: string,
  pagination?: PaginationRequest
): Promise<SessionsByGranterResponse> {
  return get<SessionsByGranterResponse>(
    `/sparkdream/session/v1/sessions_by_granter/${granter}`,
    paginationParams(pagination)
  );
}

// List sessions granted to a grantee
export async function getSessionsByGrantee(
  grantee: string,
  pagination?: PaginationRequest
): Promise<SessionsByGranteeResponse> {
  return get<SessionsByGranteeResponse>(
    `/sparkdream/session/v1/sessions_by_grantee/${grantee}`,
    paginationParams(pagination)
  );
}

// Get allowed message types for session keys
export async function getAllowedMsgTypes(): Promise<AllowedMsgTypesResponse> {
  return get<AllowedMsgTypesResponse>(
    "/sparkdream/session/v1/allowed_msg_types"
  );
}

// Get session module params
export async function getSessionParams(): Promise<SessionParamsResponse> {
  return get<SessionParamsResponse>("/sparkdream/session/v1/params");
}

// Get one grant (any type) by id
export async function getGrant(id: string): Promise<GetGrantResponse> {
  return get<GetGrantResponse>(`/sparkdream/session/v1/grants/${id}`);
}

// Grants issued by a granter. Revoked, declined and expired grants are
// deleted chain-side, so this is live grants plus COMPLETED / FIRED ones.
// The REST gateway reads an enum in a query string as its number only: the
// name ("?type=GRANT_TYPE_RECURRING_PULL") is refused with code 3.
const GRANT_TYPE_NUMBER: Record<GrantType, number> = {
  GRANT_TYPE_UNSPECIFIED: 0,
  GRANT_TYPE_SESSION_KEY: 1,
  GRANT_TYPE_RECURRING_PULL: 2,
  GRANT_TYPE_SPENDING_ALLOWANCE: 3,
  GRANT_TYPE_SCHEDULED_ONESHOT: 4,
  GRANT_TYPE_SIGN_IN: 5,
};

function grantTypeFilter(type?: GrantType): URLSearchParams | undefined {
  const n = type ? GRANT_TYPE_NUMBER[type] : 0;
  return n ? new URLSearchParams({ type: String(n) }) : undefined;
}

export async function getGrantsByGranter(granter: string, type?: GrantType): Promise<GrantsResponse> {
  return get<GrantsResponse>(`/sparkdream/session/v1/grants/by_granter/${granter}`, grantTypeFilter(type));
}

// Grants held by a grantee
export async function getGrantsByGrantee(grantee: string, type?: GrantType): Promise<GrantsResponse> {
  return get<GrantsResponse>(`/sparkdream/session/v1/grants/by_grantee/${grantee}`, grantTypeFilter(type));
}

// PENDING session keys and sign-ins awaiting this grantee's acceptance
// (chain v1.0.57). grants/by_grantee never lists them.
export async function getPendingGrantsForGrantee(grantee: string): Promise<GrantsResponse> {
  return get<GrantsResponse>(`/sparkdream/session/v1/pending_grants_for_grantee/${grantee}`);
}

// Granters whose session keys and sign-ins to this grantee are active at
// creation, without waiting for acceptance.
export async function getAllowedGranters(grantee: string): Promise<AllowedGrantersResponse> {
  return get<AllowedGrantersResponse>(`/sparkdream/session/v1/allowed_granters/${grantee}`);
}

// ── Module params (for param change proposals) ─────────────────────

// Generic param fetcher — returns the raw JSON response
export async function getModuleParams(path: string): Promise<Record<string, unknown>> {
  return get<Record<string, unknown>>(path);
}

// ── Cosmos base / Tendermint ───────────────────────────────────────

interface LatestBlockResponse {
  block: {
    header: {
      height: string;
      time?: string;
    };
  };
}

// Resolve a block height to its committed wall-clock time (RFC 3339 string).
// The collect module stores created_at/updated_at as block HEIGHTS, not unix
// timestamps, so callers that want a human date must look up the block's
// header time. Blocks are immutable, so cache effectively forever. Returns ""
// for height 0/empty (unset) or on any transport error.
export async function getBlockTime(height: string): Promise<string> {
  if (!height || height === "0") return "";
  const time = await cachedFetch(
    `blockTime|${height}`,
    async () => {
      try {
        const res = await get<LatestBlockResponse>(
          `/cosmos/base/tendermint/v1beta1/blocks/${height}`
        );
        return res.block.header.time ?? "";
      } catch {
        return "";
      }
    },
    { ttl: 86_400_000 }
  );
  // A deadline block that has not been produced yet answers 404, and the ""
  // that caches is only correct until the chain reaches that height. Drop the
  // entry so the lookup retries, rather than rendering nothing for a day after
  // the deadline actually lands. Real times are immutable and stay cached.
  if (!time) invalidate(`blockTime|${height}`);
  return time;
}

// Latest block height (decimal string). Falls back to throwing on transport errors.
// Short blocking TTL: never serves a height older than ~1 block, but collapses
// bursts (e.g. the Ticker poll and the feed's end-of-feed display).
export async function getLatestBlockHeight(): Promise<string> {
  return cachedFetch(
    "blockHeight",
    async () => {
      const res = await get<LatestBlockResponse>(
        "/cosmos/base/tendermint/v1beta1/blocks/latest"
      );
      return res.block.header.height;
    },
    { ttl: 5_000 }
  );
}

// The node's application version (the sparkdreamd build it runs), or "" when
// the node is unreachable or in archive mode. A node only changes version on
// restart, so a long TTL is fine.
export async function getNodeAppVersion(): Promise<string> {
  return cachedFetch(
    "nodeAppVersion",
    async () => {
      try {
        const res = await get<{ application_version?: { version?: string } }>(
          "/cosmos/base/tendermint/v1beta1/node_info"
        );
        return res.application_version?.version ?? "";
      } catch {
        return "";
      }
    },
    { ttl: 600_000 }
  );
}

/**
 * The license everything on the chain is published under (CC0) and the
 * dedication participants make. Falls back to the compiled constants the
 * chain serves when the query is unavailable (older node, archive mode), so
 * the statement is always shown.
 */
export async function getContentLicense(): Promise<ContentLicense> {
  return cachedFetch(
    "contentLicense",
    async () => {
      try {
        const res = await get<Partial<ContentLicense>>("/sparkdream/sparkdream/v1/content_license");
        if (!res.license || !res.dedication) return FALLBACK_CONTENT_LICENSE;
        return {
          ...FALLBACK_CONTENT_LICENSE,
          ...res,
          accepted_federated_licenses: res.accepted_federated_licenses ?? FALLBACK_CONTENT_LICENSE.accepted_federated_licenses,
        } as ContentLicense;
      } catch {
        return FALLBACK_CONTENT_LICENSE;
      }
    },
    { ttl: 3_600_000 }
  );
}

/**
 * A sample of the chain's clock: one committed block, plus how fast blocks are
 * arriving around it. Lets the UI turn a future block height (a review
 * deadline, a challenge window's end) into an expected wall-clock time, which
 * getBlockTime cannot do because the block does not exist yet.
 */
export interface BlockClock {
  /** Latest committed height at the time of the sample. */
  height: bigint;
  /** That block's header time, in epoch ms. */
  time: number;
  /** Average seconds per block over the sample window. */
  secondsPerBlock: number;
}

// Blocks to average the interval over. One block gap swings with proposer
// timing and would make a countdown jitter by minutes between polls; a few
// hundred blocks smooths that out and still tracks a genuine slowdown.
const BLOCK_CLOCK_SAMPLE = 200;
// Used when the chain is too young to sample, or the sample is nonsense.
const FALLBACK_SECONDS_PER_BLOCK = 5;

/**
 * Latest height plus the recent average block interval. Returns null if the
 * chain is unreachable, so callers can fall back to showing the raw block
 * number. Two requests at most, and the historical one is permanently cached.
 */
export async function getBlockClock(): Promise<BlockClock | null> {
  return cachedFetch(
    "blockClock",
    async () => {
      try {
        const res = await get<LatestBlockResponse>(
          "/cosmos/base/tendermint/v1beta1/blocks/latest"
        );
        const height = BigInt(res.block.header.height);
        const time = res.block.header.time ? Date.parse(res.block.header.time) : NaN;
        if (height <= BigInt(0) || !Number.isFinite(time)) return null;

        let secondsPerBlock = FALLBACK_SECONDS_PER_BLOCK;
        const span = height > BigInt(BLOCK_CLOCK_SAMPLE)
          ? BLOCK_CLOCK_SAMPLE
          : Number(height) - 1;
        if (span > 0) {
          const earlier = await getBlockTime((height - BigInt(span)).toString());
          const earlierMs = earlier ? Date.parse(earlier) : NaN;
          if (Number.isFinite(earlierMs) && time > earlierMs) {
            const sampled = (time - earlierMs) / 1000 / span;
            // Guard against a pruned or clock-skewed sample producing an
            // interval that would render an absurd countdown.
            if (sampled > 0.1 && sampled < 600) secondsPerBlock = sampled;
          }
        }
        return { height, time, secondsPerBlock };
      } catch {
        return null;
      }
    },
    // Short enough that a countdown stays honest, long enough that a list of
    // initiatives all asking at once costs one request.
    { ttl: 15_000, swr: true }
  );
}

interface TxEventAttribute { key: string; value: string }
interface TxEvent { type: string; attributes: TxEventAttribute[] }
interface TxResponseEnvelope { tx_response?: { events?: TxEvent[]; data?: string } }

/**
 * The Msg responses of a committed tx, in message order, as encoded Anys
 * (decode each with the response type's codec). Read from the TxMsgData the
 * REST gateway returns hex-encoded in tx_response.data.
 */
export async function getTxMsgResponses(hash: string): Promise<{ typeUrl: string; value: Uint8Array }[]> {
  const res = await get<TxResponseEnvelope>(`/cosmos/tx/v1beta1/txs/${hash}`);
  const hex = res.tx_response?.data;
  if (!hex) return [];
  const { TxMsgData } = await import("cosmjs-types/cosmos/base/abci/v1beta1/abci");
  const bytes = new Uint8Array(hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? []);
  return TxMsgData.decode(bytes).msgResponses.map((m) => ({ typeUrl: m.typeUrl, value: m.value }));
}

/**
 * Fetch a committed tx by hash and return the attributes of the first event
 * of `eventType` as a flat key→value map (empty if not found). Used to read a
 * message response carried only in an event — e.g. an id minted by a tx whose
 * MsgResponse isn't surfaced over REST.
 */
export async function getTxEventAttributes(
  hash: string,
  eventType: string
): Promise<Record<string, string>> {
  const res = await get<TxResponseEnvelope>(`/cosmos/tx/v1beta1/txs/${hash}`);
  const event = res.tx_response?.events?.find((e) => e.type === eventType);
  if (!event) return {};
  // SDK ≥0.45 returns plain-string attribute keys/values over REST; older
  // chains base64-encode them. This chain is on 0.53 (plain), but decode a
  // base64 fallback defensively so a proxy quirk can't silently blank the map.
  // Cosmos event attribute keys are always lowercase snake_case ASCII
  // (stake_id, post_id, unlocks_at, ...). If the raw key isn't that shape it's
  // base64 (older REST behavior); decode both key and value.
  const out: Record<string, string> = {};
  for (const a of event.attributes || []) {
    let { key, value } = a;
    if (key && !/^[a-z0-9_]+$/.test(key)) {
      try { key = atob(key); value = atob(value); } catch { /* keep raw */ }
    }
    out[key] = value;
  }
  return out;
}

// ── Cosmos SDK x/upgrade ───────────────────────────────────────────

// Plan as returned by the upgrade LCD — snake_case, deprecated fields
// (`time`, `upgraded_client_state`) are always present but the chain
// won't ship a plan that populates them, so we ignore them here.
export interface UpgradePlan {
  name: string;
  height: string;
  info: string;
}

interface CurrentUpgradePlanResponse {
  // `null` when no upgrade is currently scheduled.
  plan: UpgradePlan | null;
}

// Fetch the currently scheduled software upgrade, if any.
// Returns `null` when nothing is pending — callers can use this to
// disable cancel-upgrade flows when there's nothing to cancel.
export async function getCurrentUpgradePlan(): Promise<UpgradePlan | null> {
  const res = await get<CurrentUpgradePlanResponse>(
    "/cosmos/upgrade/v1beta1/current_plan"
  );
  return res.plan;
}

// ── Cosmos SDK x/gov ────────────────────────────────────────────────

// List gov proposals with optional status filter
export async function listGovProposals(
  status?: string,
  pagination?: PaginationRequest
): Promise<ListGovProposalsResponse> {
  const params = paginationParams(pagination);
  if (status) params.set("proposal_status", status);
  return get<ListGovProposalsResponse>("/cosmos/gov/v1/proposals", params);
}

// Get a specific gov proposal
export async function getGovProposal(
  proposalId: string
): Promise<GetGovProposalResponse> {
  return get<GetGovProposalResponse>(`/cosmos/gov/v1/proposals/${proposalId}`);
}

// Get votes for a gov proposal
export async function getGovProposalVotes(
  proposalId: string,
  pagination?: PaginationRequest
): Promise<ListGovVotesResponse> {
  return get<ListGovVotesResponse>(
    `/cosmos/gov/v1/proposals/${proposalId}/votes`,
    paginationParams(pagination)
  );
}

// The chain's own record of what a concluded gov proposal was measured
// against (bonded stake, thresholds, replaced params). null when there is
// none: the proposal was tallied before the chain kept records, or the node
// runs a version without the query. Any other failure rejects, so an outage
// is not mistaken for "no record".
export async function getGovTallyRecord(
  proposalId: string
): Promise<GovTallyRecord | null> {
  try {
    const res = await get<GetGovTallyRecordResponse>(
      `/sparkdream/commons/v1/gov_tally_record/${proposalId}`
    );
    return res.record ?? null;
  } catch (err) {
    if (isMissingEndpoint(err)) return null;
    throw err;
  }
}

// Get tally for a gov proposal
export async function getGovProposalTally(
  proposalId: string
): Promise<GetGovTallyResponse> {
  return get<GetGovTallyResponse>(
    `/cosmos/gov/v1/proposals/${proposalId}/tally`
  );
}

// Get gov module params
export async function getGovParams(): Promise<GetGovParamsResponse> {
  return get<GetGovParamsResponse>("/cosmos/gov/v1/params/tallying");
}

// Get gov deposit params
export async function getGovDepositParams(): Promise<GetGovParamsResponse> {
  return get<GetGovParamsResponse>("/cosmos/gov/v1/params/deposit");
}

// Get deposits for a gov proposal
export async function getGovProposalDeposits(
  proposalId: string,
  pagination?: PaginationRequest
): Promise<ListGovDepositsResponse> {
  return get<ListGovDepositsResponse>(
    `/cosmos/gov/v1/proposals/${proposalId}/deposits`,
    paginationParams(pagination)
  );
}

// ── Rep module ─────────────────────────────────────────────────────

export async function getRepMember(address: string): Promise<GetMemberResponse> {
  return get<GetMemberResponse>(`/sparkdream/rep/v1/member/${address}`);
}

// ── Member key migration and the alias contract ─────────────────────

/** The identity's current address, and whether `address` is a tombstone. */
export function getRepCanonical(address: string): Promise<CanonicalResponse> {
  return cachedFetch(
    `rep|canonical|${address}`,
    () => get<CanonicalResponse>(`/sparkdream/rep/v1/canonical/${address}`),
    { ttl: 60_000, swr: true }
  );
}

/** Every address a member has held, canonical first. */
export function getRepAliases(member: string): Promise<AliasesResponse> {
  return cachedFetch(
    `rep|aliases|${member}`,
    () => get<AliasesResponse>(`/sparkdream/rep/v1/aliases/${member}`),
    { ttl: 60_000, swr: true }
  );
}

export function invalidateRepMigration(): void {
  invalidate("rep|canonical|");
  invalidate("rep|aliases|");
}

export async function getRepMemberMigration(id: string): Promise<MemberMigration> {
  const res = await get<MemberMigrationResponse>(`/sparkdream/rep/v1/member_migration/${id}`);
  return res.migration;
}

/** Migrations by id, optionally filtered by status and by an address on either side. */
export function listRepMemberMigrations(
  opts: { status?: string; address?: string } = {},
  pagination?: PaginationRequest
): Promise<MemberMigrationsResponse> {
  const params = paginationParams(pagination);
  if (opts.status) params.set("status", String(MIGRATION_STATUS_NUMBER[opts.status] ?? 0));
  if (opts.address) params.set("address", opts.address);
  return get<MemberMigrationsResponse>("/sparkdream/rep/v1/member_migrations", params);
}

async function pendingMigration(path: string): Promise<MemberMigration | null> {
  try {
    const res = await get<MemberMigrationResponse>(path);
    return res.migration?.id && res.migration.id !== "0" ? res.migration : null;
  } catch (err) {
    // NotFound means nothing is pending.
    if (isMissingEndpoint(err)) return null;
    throw err;
  }
}

/** The pending migration away from `member` (the old address), or null. */
export function getRepPendingMigration(member: string): Promise<MemberMigration | null> {
  return pendingMigration(`/sparkdream/rep/v1/pending_migration/${member}`);
}

/** The pending migration whose new address is `address`, or null. */
export function getRepPendingMigrationByTarget(address: string): Promise<MemberMigration | null> {
  return pendingMigration(`/sparkdream/rep/v1/pending_migration_by_target/${address}`);
}

/** The unexpired sealed recovery commit with this seal (hex), or null. */
export async function getRepRecoveryCommit(sealedHex: string): Promise<RecoveryCommit | null> {
  try {
    const res = await get<{ commit: RecoveryCommit }>(`/sparkdream/rep/v1/recovery_commit/${sealedHex}`);
    return res.commit ?? null;
  } catch (err) {
    if (isMissingEndpoint(err)) return null;
    throw err;
  }
}

/** The unexpired sealed recovery commits an address submitted. */
export async function listRepRecoveryCommitsBySubmitter(submitter: string): Promise<RecoveryCommit[]> {
  try {
    const res = await get<{ commits?: RecoveryCommit[] }>(`/sparkdream/rep/v1/recovery_commits_by_submitter/${submitter}`);
    return res.commits ?? [];
  } catch (err) {
    if (isMissingEndpoint(err)) return [];
    throw err;
  }
}

export async function getRepRecoveryCommitments(member: string): Promise<RecoveryCommitmentSet> {
  const res = await get<RecoveryCommitmentsResponse>(`/sparkdream/rep/v1/recovery_commitments/${member}`);
  return res.set ?? {};
}

export async function listRepMembers(
  pagination?: PaginationRequest
): Promise<ListMemberResponse> {
  return get<ListMemberResponse>("/sparkdream/rep/v1/member", paginationParams(pagination));
}

export async function membersByTrustLevel(
  trustLevel: string,
  pagination?: PaginationRequest
): Promise<MembersByTrustLevelResponse> {
  return get<MembersByTrustLevelResponse>(
    `/sparkdream/rep/v1/members_by_trust_level/${trustLevel}`,
    paginationParams(pagination)
  );
}

export async function getRepProject(id: string): Promise<GetProjectResponse> {
  return get<GetProjectResponse>(`/sparkdream/rep/v1/project/${id}`);
}

// The rep list queries sort chain-side: sort_by orders the complete set
// before pagination (direction still follows pagination.reverse), so a sorted
// first page is a true global first page, not a re-ordering of one loaded
// page. Project keys: id | name | budget | status. Initiative keys:
// id | title | status | budget | tier | conviction.
export type ProjectSortKey = "id" | "name" | "budget" | "status";
export type InitiativeSortKey = "id" | "title" | "status" | "budget" | "tier" | "conviction";

function sortedPaginationParams(
  pagination?: PaginationRequest,
  sortBy?: string
): URLSearchParams {
  const params = paginationParams(pagination);
  if (sortBy) params.set("sort_by", sortBy);
  return params;
}

export async function listRepProjects(
  pagination?: PaginationRequest,
  sortBy?: ProjectSortKey
): Promise<ListProjectResponse> {
  return get<ListProjectResponse>(
    "/sparkdream/rep/v1/project",
    sortedPaginationParams(pagination, sortBy)
  );
}

export async function getRepInitiative(id: string): Promise<GetInitiativeResponse> {
  return get<GetInitiativeResponse>(`/sparkdream/rep/v1/initiative/${id}`);
}

export async function listRepInitiatives(
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<ListInitiativeResponse> {
  return get<ListInitiativeResponse>(
    "/sparkdream/rep/v1/initiative",
    sortedPaginationParams(pagination, sortBy)
  );
}

export async function initiativesByProject(
  projectId: string,
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<InitiativesByProjectResponse> {
  return get<InitiativesByProjectResponse>(
    `/sparkdream/rep/v1/initiatives_by_project/${projectId}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

// Chains older than the repeated-response fix returned singular scalars from
// these two endpoints; against such a node the fields below are simply absent
// and callers should fall back to deriving the tab from listRepInitiatives.
export async function availableInitiatives(
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<AvailableInitiativesResponse> {
  return get<AvailableInitiativesResponse>(
    "/sparkdream/rep/v1/available_initiatives",
    sortedPaginationParams(pagination, sortBy)
  );
}

export async function initiativesByAssignee(
  assignee: string,
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<InitiativesByAssigneeResponse> {
  return get<InitiativesByAssigneeResponse>(
    `/sparkdream/rep/v1/initiatives_by_assignee/${assignee}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

// Authorship lookups. Both endpoints land with the chain release that adds
// Initiative.creator; against an older node they 404 and callers fall back to
// the unfiltered list.
export async function initiativesByCreator(
  creator: string,
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<InitiativesByCreatorResponse> {
  return get<InitiativesByCreatorResponse>(
    `/sparkdream/rep/v1/initiatives_by_creator/${creator}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

export async function projectsByCreator(
  creator: string,
  pagination?: PaginationRequest,
  sortBy?: ProjectSortKey
): Promise<ProjectsByCreatorResponse> {
  return get<ProjectsByCreatorResponse>(
    `/sparkdream/rep/v1/projects_by_creator/${creator}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

// Projects a member is an admin of (under every address they have used);
// with invited=true, the projects they are invited to and have not accepted.
export async function projectsByAdmin(
  admin: string,
  opts?: { invited?: boolean; pagination?: PaginationRequest; sortBy?: ProjectSortKey }
): Promise<ProjectsByAdminResponse> {
  const params = sortedPaginationParams(opts?.pagination, opts?.sortBy);
  if (opts?.invited) params.set("invited", "true");
  return get<ProjectsByAdminResponse>(`/sparkdream/rep/v1/projects_by_admin/${admin}`, params);
}

// OPEN initiatives reserved for a member by a live offer. A lapsed offer is
// not listed.
export async function initiativesOfferedTo(
  member: string,
  pagination?: PaginationRequest,
  sortBy?: InitiativeSortKey
): Promise<InitiativesOfferedToResponse> {
  return get<InitiativesOfferedToResponse>(
    `/sparkdream/rep/v1/initiatives_offered_to/${member}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

// Reputation the conviction stakes on one content item earned its author
// this season. targetType is the StakeTargetType number (4 blog post, 5 forum
// post, 6 collection, 11 blog reply).
export async function getContentRep(
  targetType: number,
  targetId: string
): Promise<ContentRepResponse> {
  return get<ContentRepResponse>(`/sparkdream/rep/v1/content_rep/${targetType}/${targetId}`);
}

export async function projectsByCouncil(
  council: string,
  pagination?: PaginationRequest,
  sortBy?: ProjectSortKey
): Promise<ProjectsByCouncilResponse> {
  return get<ProjectsByCouncilResponse>(
    `/sparkdream/rep/v1/projects_by_council/${encodeURIComponent(council)}`,
    sortedPaginationParams(pagination, sortBy)
  );
}

// Initiative challenges. A challenger locks DREAM against submitted work; the
// assignee answers or the challenge auto-upholds at its deadline, and a
// contested answer goes to a lot-drawn jury.

export async function getRepChallenge(id: string): Promise<GetChallengeResponse> {
  return get<GetChallengeResponse>(`/sparkdream/rep/v1/challenge/${id}`);
}

export async function listRepChallenges(
  pagination?: PaginationRequest
): Promise<ListChallengeResponse> {
  return get<ListChallengeResponse>(
    "/sparkdream/rep/v1/challenge",
    paginationParams(pagination)
  );
}

/**
 * The FIRST challenge recorded against an initiative, as an id plus a numeric
 * status — the chain's response message holds no more than that. Used only to
 * backstop the paged listRepChallenges scan, which reads newest-first and so
 * misses exactly the oldest challenge this one returns.
 */
export async function challengesByInitiative(
  initiativeId: string
): Promise<ChallengesByInitiativeResponse> {
  return get<ChallengesByInitiativeResponse>(
    `/sparkdream/rep/v1/challenges_by_initiative/${initiativeId}`
  );
}

// Initiative review (chain commits 70dce72 / 32f2cee). Nodes older than
// v1.0.31 don't serve any of these; callers treat a failure as "no reviewer
// gate on this chain" and fall back to the conviction-only presentation.

/**
 * Every review round's verdicts on one initiative, plus what the current round
 * adds up to against the gate. There is no round selector by design: rounds
 * number from zero and max_review_rounds bounds the set at three, so the whole
 * history comes back at once.
 */
export async function initiativeReviews(initiativeId: string): Promise<InitiativeReviewsResponse> {
  return get<InitiativeReviewsResponse>(
    `/sparkdream/rep/v1/initiative_reviews/${initiativeId}`
  );
}

/**
 * Live conviction for one initiative.
 *
 * The list and detail reads return the chain's last *stored* recompute, which
 * lags on purpose: EndBlocker refreshes conviction from a due-time queue under a
 * per-block work budget, so a stake placed a moment ago may not be reflected yet
 * (x/rep/keeper/conviction_queue.go). This query calls UpdateInitiativeConvictionLazy
 * first, so it is the only read that never serves a stale figure — at the cost
 * of a full stake walk for that one initiative, which is why it is asked for a
 * card someone is actually looking at rather than for a page of rows.
 */
export async function initiativeConviction(
  initiativeId: string
): Promise<InitiativeConvictionResponse> {
  return get<InitiativeConvictionResponse>(
    `/sparkdream/rep/v1/initiative_conviction/${initiativeId}`
  );
}

/** DREAM escrowed against an initiative, with each contribution's reclaim state. */
export async function reviewBounty(initiativeId: string): Promise<ReviewBountyResponse> {
  return get<ReviewBountyResponse>(
    `/sparkdream/rep/v1/review_bounty/${initiativeId}`
  );
}

/** DREAM escrowed against an initiative for its assignee, paid on completion,
 *  with each contribution's reclaim state. Answers with an empty bounty when
 *  nothing is escrowed. */
export async function initiativeBounty(initiativeId: string): Promise<InitiativeBountyResponse> {
  return get<InitiativeBountyResponse>(
    `/sparkdream/rep/v1/initiative_bounty/${initiativeId}`
  );
}

/** SPARK sponsors escrowed against an initiative for its assignee, paid on
 *  completion and refunded otherwise, with each sponsor's reclaim state
 *  (chain v1.1.2). */
export async function initiativeSponsorship(initiativeId: string): Promise<InitiativeSponsorshipResponse> {
  return get<InitiativeSponsorshipResponse>(
    `/sparkdream/rep/v1/initiative_sponsorship/${initiativeId}`
  );
}

/**
 * Review rounds awaiting an Operations Committee decision. Escalation is
 * recorded in its own set rather than on the initiative, so this query is the
 * only way for the committee to find what is waiting on it.
 */
export async function escalatedReviews(): Promise<EscalatedReviewsResponse> {
  return get<EscalatedReviewsResponse>("/sparkdream/rep/v1/escalated_reviews");
}

/**
 * Funding state of every bonded-role SPARK reward pool, plus how much of
 * today's community-pool allowance x/rep has already drawn. The pools are
 * derived sub-addresses with no other read surface, so automatic funding is
 * otherwise invisible.
 */
export async function roleRewardPools(): Promise<RoleRewardPoolsResponse> {
  return get<RoleRewardPoolsResponse>("/sparkdream/rep/v1/role_reward_pools");
}

/**
 * A bonded role holder's shared accountability record: per-kind action
 * counters, verdict streaks, overturn cooldown and the accuracy ring. The
 * record gates reward-pool pay and drives demotion.
 */
export async function roleActivity(
  roleType: RoleTypeValue,
  address: string
): Promise<RoleActivityResponse> {
  return get<RoleActivityResponse>(
    `/sparkdream/rep/v1/role_activity/${roleType}/${address}`
  );
}

/**
 * The jury reviews an address has been seated on. `pendingOnly` narrows it to
 * summons they can still act on — jury duty pays but is infrequent, and there
 * is no other way to ask "am I seated" short of paging every review.
 */
// Every jury review, paged. An invited expert has no by-expert index (and
// interims_by_assignee returns a single stub record), so the expert's pending
// testimonies are found by scanning recent reviews.
export async function listJuryReviews(
  pagination?: PaginationRequest
): Promise<JuryReviewsByJurorResponse> {
  return get<JuryReviewsByJurorResponse>(
    "/sparkdream/rep/v1/jury_review",
    paginationParams(pagination)
  );
}

export async function juryReviewsByJuror(
  juror: string,
  pendingOnly?: boolean,
  pagination?: PaginationRequest
): Promise<JuryReviewsByJurorResponse> {
  const params = paginationParams(pagination);
  if (pendingOnly) params.set("pending_only", "true");
  return get<JuryReviewsByJurorResponse>(
    `/sparkdream/rep/v1/jury_reviews_by_juror/${juror}`,
    params
  );
}

export async function getRepStake(id: string): Promise<GetStakeResponse> {
  return get<GetStakeResponse>(`/sparkdream/rep/v1/stake/${id}`);
}

export async function stakesByStaker(
  staker: string,
  pagination?: PaginationRequest
): Promise<StakesByStakerResponse> {
  return get<StakesByStakerResponse>(
    `/sparkdream/rep/v1/stakes_by_staker/${staker}`,
    paginationParams(pagination)
  );
}

// All stakes on one target (e.g. every stake backing an initiative's
// conviction), full Stake shape with pagination. Unlike stakes_by_staker,
// this query returns the correct repeated `stakes` array on the current node,
// so it backs the per-initiative "your stakes" view. targetType is the numeric
// StakeTargetType (0 = initiative).
export async function stakesByTarget(
  targetType: number,
  targetId: string,
  pagination?: PaginationRequest
): Promise<StakesByTargetResponse> {
  return get<StakesByTargetResponse>(
    `/sparkdream/rep/v1/stakes_by_target/${targetType}/${targetId}`,
    paginationParams(pagination)
  );
}

// Conviction behind one content target (4 blog post, 6 collection, 11 blog
// reply): what the chain compares against conviction_renewal_threshold when an
// anonymous item reaches expiry.
export async function contentConviction(
  targetType: number,
  targetId: string
): Promise<ContentConvictionResponse> {
  return get<ContentConvictionResponse>(`/sparkdream/rep/v1/content_conviction/${targetType}/${targetId}`);
}

// Pooled MEMBER / TAG stakes. These targets have no numeric id, so
// stakes_by_target cannot list them; the pool carries the total.
export async function memberStakePool(member: string): Promise<StakePoolResponse> {
  return get<StakePoolResponse>(`/sparkdream/rep/v1/member_stake_pool/${member}`);
}

export async function tagStakePool(tag: string): Promise<StakePoolResponse> {
  return get<StakePoolResponse>(`/sparkdream/rep/v1/tag_stake_pool/${encodeURIComponent(tag)}`);
}

export async function pendingStakeRewards(stakeId: string): Promise<PendingStakeRewardsResponse> {
  return get<PendingStakeRewardsResponse>(
    `/sparkdream/rep/v1/stake/${stakeId}/pending_rewards`
  );
}

// Author bond for one content item. targetType is the numeric StakeTargetType
// (7=blog, 8=forum, 9=collection author bond). Returns bond_amount "0" when
// no bond exists.
export async function getAuthorBond(
  targetType: number,
  targetId: string
): Promise<AuthorBondResponse> {
  return get<AuthorBondResponse>(
    `/sparkdream/rep/v1/author_bond/${targetType}/${targetId}`
  );
}

// All author bond stakes for a bond target type. Used to mark/filter bonded
// posts in list views; each Stake carries target_id, amount, and created_at.
export async function authorBondsByType(
  targetType: number,
  pagination?: PaginationRequest
): Promise<AuthorBondsByTypeResponse> {
  return get<AuthorBondsByTypeResponse>(
    `/sparkdream/rep/v1/author_bonds_by_type/${targetType}`,
    paginationParams(pagination)
  );
}

// Active content challenge on a target, or null — the chain answers 404 when
// no challenge is active for the target.
export async function contentChallengeByTarget(
  targetType: number,
  targetId: string
): Promise<ContentChallenge | null> {
  try {
    const res = await get<ContentChallengesByTargetResponse>(
      `/sparkdream/rep/v1/content_challenges_by_target/${targetType}/${targetId}`
    );
    return res.content_challenge ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getRepInvitation(id: string): Promise<GetInvitationResponse> {
  return get<GetInvitationResponse>(`/sparkdream/rep/v1/invitation/${id}`);
}

export async function listRepInvitations(
  pagination?: PaginationRequest
): Promise<ListInvitationResponse> {
  return get<ListInvitationResponse>("/sparkdream/rep/v1/invitation", paginationParams(pagination));
}

export async function invitationsByInviter(
  inviter: string,
  pagination?: PaginationRequest
): Promise<InvitationsByInviterResponse> {
  return get<InvitationsByInviterResponse>(
    `/sparkdream/rep/v1/invitations_by_inviter/${inviter}`,
    paginationParams(pagination)
  );
}

export async function getRepParams(): Promise<RepParamsResponse> {
  return get<RepParamsResponse>("/sparkdream/rep/v1/params");
}

export async function getRequiredInvitationStake(
  inviter: string,
): Promise<RequiredInvitationStakeResponse> {
  return get<RequiredInvitationStakeResponse>(
    `/sparkdream/rep/v1/required_invitation_stake/${inviter}`,
  );
}

// Treasury inflow/outflow accounting (commit 5da98bd): the 10% TreasuryShare
// from initiative completions accrues to `season_inflow`; PayDREAMFromTreasury-
// First drains to `season_outflow` on interim & retro-PGF payouts when the
// matching flag is on.
export interface QueryTreasuryStatusResponse {
  balance: string;
  max_balance: string;
  season_inflow: string;
  season_outflow: string;
  season_burned: string;
}

export async function getRepTreasuryStatus(): Promise<QueryTreasuryStatusResponse> {
  return get<QueryTreasuryStatusResponse>("/sparkdream/rep/v1/treasury_status");
}

/** Collect unique tags from all projects and initiatives. */
export async function collectTags(): Promise<string[]> {
  const [projects, initiatives] = await Promise.all([
    listRepProjects({ limit: "200" }).catch(() => ({ project: [], pagination: { next_key: null, total: "0" } })),
    listRepInitiatives({ limit: "200" }).catch(() => ({ initiative: [], pagination: { next_key: null, total: "0" } })),
  ]);
  const tags = new Set<string>();
  for (const p of projects.project || []) {
    for (const t of p.tags || []) tags.add(t);
  }
  for (const i of initiatives.initiative || []) {
    for (const t of i.tags || []) tags.add(t);
  }
  return Array.from(tags).sort();
}

// ── Commons module ──────────────────────────────────────────────────

// ── Collect module ─────────────────────────────────────────────────

export async function getCollection(id: string): Promise<GetCollectionResponse> {
  return get<GetCollectionResponse>(`/sparkdream/collect/v1/collection/${id}`);
}

export async function getCollectionsByOwner(
  owner: string,
  pagination?: PaginationRequest
): Promise<ListCollectionsResponse> {
  return get<ListCollectionsResponse>(
    `/sparkdream/collect/v1/collections_by_owner/${owner}`,
    paginationParams(pagination)
  );
}

export async function listPublicCollections(
  pagination?: PaginationRequest
): Promise<ListCollectionsResponse> {
  return get<ListCollectionsResponse>(
    "/sparkdream/collect/v1/public_collections",
    paginationParams(pagination)
  );
}

export async function listPublicCollectionsByType(
  collectionType: string,
  pagination?: PaginationRequest
): Promise<ListCollectionsResponse> {
  return get<ListCollectionsResponse>(
    `/sparkdream/collect/v1/public_collections_by_type/${collectionType}`,
    paginationParams(pagination)
  );
}

export async function getCollectionsByCollaborator(
  address: string,
  pagination?: PaginationRequest
): Promise<ListCollectionsResponse> {
  return get<ListCollectionsResponse>(
    `/sparkdream/collect/v1/collections_by_collaborator/${address}`,
    paginationParams(pagination)
  );
}

export async function getCollectionItem(id: string): Promise<GetItemResponse> {
  return get<GetItemResponse>(`/sparkdream/collect/v1/item/${id}`);
}

export async function listCollectionItems(
  collectionId: string,
  pagination?: PaginationRequest
): Promise<ListItemsResponse> {
  return get<ListItemsResponse>(
    `/sparkdream/collect/v1/items/${collectionId}`,
    paginationParams(pagination)
  );
}

export async function getCollaborators(
  collectionId: string
): Promise<ListCollaboratorsResponse> {
  return get<ListCollaboratorsResponse>(
    `/sparkdream/collect/v1/collaborators/${collectionId}`
  );
}

// Curator activity. Bond and registration data moved to the generic
// BondedRole record in x/rep (ROLE_TYPE_COLLECT_CURATOR); use getBondedRole
// or listBondedRolesByType for those.
export async function getCuratorActivity(
  address: string
): Promise<GetCuratorActivityResponse> {
  return get<GetCuratorActivityResponse>(
    `/sparkdream/collect/v1/curator_activity/${address}`
  );
}

export async function getCurationSummary(
  collectionId: string
): Promise<GetCurationSummaryResponse> {
  return get<GetCurationSummaryResponse>(
    `/sparkdream/collect/v1/curation_summary/${collectionId}`
  );
}

export async function listCurationReviews(
  collectionId: string,
  pagination?: PaginationRequest
): Promise<ListCurationReviewsResponse> {
  return get<ListCurationReviewsResponse>(
    `/sparkdream/collect/v1/curation_reviews/${collectionId}`,
    paginationParams(pagination)
  );
}

export async function getSponsorshipRequest(
  collectionId: string
): Promise<GetSponsorshipRequestResponse> {
  return get<GetSponsorshipRequestResponse>(
    `/sparkdream/collect/v1/sponsorship_request/${collectionId}`
  );
}

export async function listSponsorshipRequests(
  pagination?: PaginationRequest
): Promise<ListSponsorshipRequestsResponse> {
  return get<ListSponsorshipRequestsResponse>(
    "/sparkdream/collect/v1/sponsorship_requests",
    paginationParams(pagination)
  );
}

export async function getEndorsement(
  collectionId: string
): Promise<GetEndorsementResponse> {
  return get<GetEndorsementResponse>(
    `/sparkdream/collect/v1/endorsement/${collectionId}`
  );
}

export async function getCollectionConviction(
  collectionId: string
): Promise<CollectionConvictionResponse> {
  return get<CollectionConvictionResponse>(
    `/sparkdream/collect/v1/collection_conviction/${collectionId}`
  );
}

export async function getCollectParams(): Promise<CollectParamsResponse> {
  return get<CollectParamsResponse>("/sparkdream/collect/v1/params");
}

// Reviews authored by one curator across all collections. Backs the "My
// reviews" list in the curator dashboard.
export async function listCurationReviewsByCurator(
  curator: string,
  pagination?: PaginationRequest
): Promise<ListCurationReviewsByCuratorResponse> {
  return get<ListCurationReviewsByCuratorResponse>(
    `/sparkdream/collect/v1/curation_reviews_by_curator/${curator}`,
    paginationParams(pagination)
  );
}

// Aggregated flags on one collection (target_type 1) or item (2). target_type
// is the numeric FlagTargetType value the URL template expects.
export async function getCollectionContentFlag(
  targetId: string,
  targetType: number
): Promise<GetCollectionFlagResponse> {
  return get<GetCollectionFlagResponse>(
    `/sparkdream/collect/v1/content_flag/${targetId}/${targetType}`
  );
}

// All content currently in the collect flag-review queue — the sentinel
// moderation feed for collections (mirrors the forum flagged feed).
export async function listCollectionFlaggedContent(
  pagination?: PaginationRequest
): Promise<ListFlaggedContentResponse> {
  return get<ListFlaggedContentResponse>(
    "/sparkdream/collect/v1/flagged_content",
    paginationParams(pagination)
  );
}

export async function getCollectionHideRecord(
  id: string
): Promise<GetHideRecordResponse> {
  return get<GetHideRecordResponse>(`/sparkdream/collect/v1/hide_record/${id}`);
}

// Hide records on a given collection/item, used to surface an active hide (and
// its appeal status) on the content itself.
export async function listCollectionHideRecordsByTarget(
  targetId: string,
  targetType: number
): Promise<ListHideRecordsByTargetResponse> {
  return get<ListHideRecordsByTargetResponse>(
    `/sparkdream/collect/v1/hide_records_by_target/${targetId}/${targetType}`
  );
}

// All hide records created by a sentinel (most recent first), powering the
// "My hides" list in the Wonders sentinel panel. Council hides carry no
// sentinel address and are not returned.
export async function listCollectionHideRecordsBySentinel(
  sentinel: string,
  pagination?: PaginationRequest
): Promise<ListHideRecordsBySentinelResponse> {
  return get<ListHideRecordsBySentinelResponse>(
    `/sparkdream/collect/v1/hide_records_by_sentinel/${sentinel}`,
    paginationParams(pagination)
  );
}

// ── Name module ───────────────────────────────────────────────────

export async function getNameParams(): Promise<NameParamsResponse> {
  return get<NameParamsResponse>("/sparkdream/name/v1/params");
}

export async function resolveName(name: string): Promise<ResolveResponse> {
  return get<ResolveResponse>(`/sparkdream/name/v1/resolve/${name}`);
}

export async function reverseResolveName(address: string): Promise<ReverseResolveResponse> {
  return get<ReverseResolveResponse>(`/sparkdream/name/v1/reverse_resolve/${address}`);
}

export async function getOwnerInfo(address: string): Promise<GetOwnerInfoResponse> {
  return get<GetOwnerInfoResponse>(`/sparkdream/name/v1/owner_info/${address}`);
}

export async function listNamesByOwner(
  address: string,
  pagination?: PaginationRequest
): Promise<ListNamesResponse> {
  return get<ListNamesResponse>(
    `/sparkdream/name/v1/names/${address}`,
    paginationParams(pagination)
  );
}

// Names where `address` is the *accepted* resolver target. Pending (set but
// not yet accepted) targets are not enumerable — the target accepts by name.
export async function listTargetsForAddress(
  address: string,
  pagination?: PaginationRequest
): Promise<ListTargetsResponse> {
  return get<ListTargetsResponse>(
    `/sparkdream/name/v1/targets/${address}`,
    paginationParams(pagination)
  );
}

export async function getDispute(name: string): Promise<GetDisputeResponse> {
  return get<GetDisputeResponse>(`/sparkdream/name/v1/dispute/${name}`);
}

export async function listDisputes(
  pagination?: PaginationRequest
): Promise<ListDisputeResponse> {
  return get<ListDisputeResponse>(
    "/sparkdream/name/v1/dispute",
    paginationParams(pagination)
  );
}

// ── Commons module ──────────────────────────────────────────────────

// ── Forum module ──────────────────────────────────────────────────

export async function getForumParams(): Promise<ForumParamsResponse> {
  return get<ForumParamsResponse>("/sparkdream/forum/v1/params");
}

// List all HideRecord rows (one per currently-hidden post). Client filters by
// sentinel address to surface the caller's own hides for self-correction
// within params.sentinel_unhide_window.
export async function listHideRecords(pagination?: PaginationRequest): Promise<ListHideRecordsResponse> {
  return get<ListHideRecordsResponse>(
    "/sparkdream/forum/v1/hide_record",
    paginationParams(pagination)
  );
}

export async function getForumStatus(): Promise<ForumStatusResponse> {
  return get<ForumStatusResponse>("/sparkdream/forum/v1/forum_status");
}

export async function listCategories(
  pagination?: PaginationRequest
): Promise<ListCategoryResponse> {
  return get<ListCategoryResponse>("/sparkdream/commons/v1/category", paginationParams(pagination));
}

export async function getForumPost(postId: string): Promise<ForumGetPostResponse> {
  return get<ForumGetPostResponse>(`/sparkdream/forum/v1/post/${postId}`);
}

export async function listForumPosts(
  pagination?: PaginationRequest
): Promise<ForumListPostResponse> {
  return get<ForumListPostResponse>("/sparkdream/forum/v1/post", paginationParams(pagination));
}

export async function listForumPostsByCategory(
  categoryId: string,
  status: string,
  pagination?: PaginationRequest
): Promise<PostsResponse> {
  return get<PostsResponse>(
    `/sparkdream/forum/v1/posts/${categoryId}/${status}`,
    paginationParams(pagination)
  );
}

// ── Member polls (x-forum-spec §18) ──────────────────────────────────
// The poll attached to a thread root, keyed by the root's post id. A thread
// without one answers NotFound (the caller treats a rejection as "no poll").
export async function getForumPoll(postId: string): Promise<ForumPollResponse> {
  return get<ForumPollResponse>(`/sparkdream/forum/v1/poll/${postId}`);
}

// Polls of one status in post id order (reverse for newest first); no status
// lists the open ones.
export async function listForumPolls(
  status?: string,
  pagination?: PaginationRequest
): Promise<ForumPollsResponse> {
  const params = paginationParams(pagination);
  if (status) params.set("status", status);
  return get<ForumPollsResponse>("/sparkdream/forum/v1/polls", params);
}

// Open votes on a member poll; a secret poll has none.
export async function getForumPollVotes(
  postId: string,
  pagination?: PaginationRequest
): Promise<ForumPollVotesResponse> {
  return get<ForumPollVotesResponse>(
    `/sparkdream/forum/v1/poll_votes/${postId}`,
    paginationParams(pagination)
  );
}

// One member's open vote, resolved through their key migrations. NotFound
// when they have not voted.
export async function getForumPollVote(postId: string, voter: string): Promise<ForumPollVoteResponse> {
  return get<ForumPollVoteResponse>(`/sparkdream/forum/v1/poll_vote/${postId}/${voter}`);
}

// ── Discussion subjects (x-forum-spec §19) ───────────────────────────
// The live threads about a subject (a content reference such as
// "rep/initiative/5"): the pins that count, then one page of every thread.
// Empty while the subject is missing or withheld.
export async function getDiscussions(
  subject: string,
  pagination?: PaginationRequest
): Promise<DiscussionsResponse> {
  const params = paginationParams(pagination);
  params.set("subject", subject);
  return get<DiscussionsResponse>("/sparkdream/forum/v1/discussions", params);
}

export async function getForumThread(
  rootId: string,
  pagination?: PaginationRequest
): Promise<ThreadResponse> {
  return get<ThreadResponse>(
    `/sparkdream/forum/v1/thread/${rootId}`,
    paginationParams(pagination)
  );
}

export async function getUserForumPosts(
  author: string,
  pagination?: PaginationRequest
): Promise<UserPostsResponse> {
  return get<UserPostsResponse>(
    `/sparkdream/forum/v1/user_posts/${author}`,
    paginationParams(pagination)
  );
}

export async function getTopForumPosts(
  categoryId: string,
  timeRange: string,
  pagination?: PaginationRequest
): Promise<TopPostsResponse> {
  return get<TopPostsResponse>(
    `/sparkdream/forum/v1/top_posts/${categoryId}/${timeRange}`,
    paginationParams(pagination)
  );
}

// Every pinned root post of a category, or of all categories when categoryId
// is "0". The chain filters as it pages, so next_key alone marks the end.
export async function getPinnedForumPosts(categoryId: string): Promise<ForumPost[]> {
  const posts: ForumPost[] = [];
  let key: string | undefined;
  // Hard cap so a misbehaving LCD can't keep this paging forever.
  for (let page = 0; page < 20; page++) {
    const res = await get<PinnedPostsResponse>(
      `/sparkdream/forum/v1/pinned_posts/${categoryId}`,
      paginationParams({ limit: "100", ...(key ? { key } : {}) })
    );
    posts.push(...(res.posts || []));
    key = res.pagination?.next_key || undefined;
    if (!key) break;
  }
  return posts;
}

export async function getLockedThreads(
  pagination?: PaginationRequest
): Promise<LockedThreadsResponse> {
  return get<LockedThreadsResponse>(
    "/sparkdream/forum/v1/locked_threads",
    paginationParams(pagination)
  );
}

export async function getForumThreadMetadata(
  threadId: string
): Promise<GetThreadMetadataResponse> {
  return get<GetThreadMetadataResponse>(`/sparkdream/forum/v1/thread_metadata/${threadId}`);
}

export async function getThreadFollowCount(
  threadId: string
): Promise<ThreadFollowCountResponse> {
  return get<ThreadFollowCountResponse>(`/sparkdream/forum/v1/thread_follow_count/${threadId}`);
}

export async function getThreadFollowers(
  threadId: string,
  pagination?: PaginationRequest
): Promise<ThreadFollowersResponse> {
  return get<ThreadFollowersResponse>(
    `/sparkdream/forum/v1/thread_followers/${threadId}`,
    paginationParams(pagination)
  );
}

export async function getUserFollowedThreads(
  user: string,
  pagination?: PaginationRequest
): Promise<UserFollowedThreadsResponse> {
  return get<UserFollowedThreadsResponse>(
    `/sparkdream/forum/v1/user_followed_threads/${user}`,
    paginationParams(pagination)
  );
}

export async function isFollowingThread(
  threadId: string,
  user: string
): Promise<IsFollowingThreadResponse> {
  return get<IsFollowingThreadResponse>(
    `/sparkdream/forum/v1/is_following_thread/${threadId}/${user}`
  );
}

// Bounties

export async function getForumBounty(id: string): Promise<GetBountyResponse> {
  return get<GetBountyResponse>(`/sparkdream/forum/v1/bounty/${id}`);
}

export async function listForumBounties(
  pagination?: PaginationRequest
): Promise<ListBountyResponse> {
  return get<ListBountyResponse>("/sparkdream/forum/v1/bounty", paginationParams(pagination));
}

// Note: the chain also exposes active_bounties and user_bounties queries, but
// their responses are flat single records (one bounty_id/thread_id/amount),
// not lists — use listForumBounties and filter client-side instead.

export async function getBountyByThread(threadId: string): Promise<BountyByThreadResponse> {
  return get<BountyByThreadResponse>(`/sparkdream/forum/v1/bounty_by_thread/${threadId}`);
}

// Tag budgets

export async function getTagBudget(id: string): Promise<GetTagBudgetResponse> {
  return get<GetTagBudgetResponse>(`/sparkdream/rep/v1/tag_budget/${id}`);
}

export async function listTagBudgets(
  pagination?: PaginationRequest
): Promise<ListTagBudgetResponse> {
  return get<ListTagBudgetResponse>("/sparkdream/rep/v1/tag_budget", paginationParams(pagination));
}

export async function getTagBudgetAwards(
  budgetId: string,
  pagination?: PaginationRequest
): Promise<TagBudgetAwardsResponse> {
  return get<TagBudgetAwardsResponse>(
    `/sparkdream/rep/v1/tag_budget_awards/${budgetId}`,
    paginationParams(pagination)
  );
}

// Flags & moderation

export async function getPostFlags(postId: string): Promise<GetPostFlagResponse> {
  return get<GetPostFlagResponse>(`/sparkdream/forum/v1/post_flags/${postId}`);
}

// Every PostFlag record on the chain, paged. Used by the "Flagged" feed to
// surface posts the community has reported (the flag_review_queue endpoint is a
// single-post stub, so we list all flags and resolve each to its post).
export async function listPostFlags(
  pagination?: PaginationRequest
): Promise<AllPostFlagResponse> {
  return get<AllPostFlagResponse>(
    "/sparkdream/forum/v1/post_flag",
    paginationParams(pagination)
  );
}

export async function getFlagReviewQueue(
  pagination?: PaginationRequest
): Promise<FlagReviewQueueResponse> {
  return get<FlagReviewQueueResponse>(
    "/sparkdream/forum/v1/flag_review_queue",
    paginationParams(pagination)
  );
}

// Sentinels — bond/status now flow through the generic bonded-role primitive
// in x/rep (see getBondedRole below). Forum-specific action counters still
// live here.

export async function getSentinelActivity(
  address: string
): Promise<GetSentinelActivityResponse> {
  return get<GetSentinelActivityResponse>(
    `/sparkdream/forum/v1/sentinel_activity/${address}`
  );
}

// Bonded roles (x/rep)

export async function getBondedRole(
  roleType: RoleTypeValue,
  address: string
): Promise<BondedRoleResponse> {
  return get<BondedRoleResponse>(
    `/sparkdream/rep/v1/bonded_role/${roleType}/${address}`
  );
}

export async function listBondedRolesByType(
  roleType: RoleTypeValue,
  pagination?: PaginationRequest
): Promise<BondedRolesByTypeResponse> {
  return get<BondedRolesByTypeResponse>(
    `/sparkdream/rep/v1/bonded_roles_by_type/${roleType}`,
    paginationParams(pagination)
  );
}

export async function getBondedRoleConfig(
  roleType: RoleTypeValue
): Promise<BondedRoleConfigResponse> {
  return get<BondedRoleConfigResponse>(
    `/sparkdream/rep/v1/bonded_role_config/${roleType}`
  );
}

// Member standing

export async function getMemberStanding(member: string): Promise<MemberStandingResponse> {
  return get<MemberStandingResponse>(`/sparkdream/forum/v1/member_standing/${member}`);
}

// Tags

export async function listTags(
  pagination?: PaginationRequest
): Promise<ListTagResponse> {
  return cachedFetch(
    `tags|${pagination?.limit ?? ""}|${pagination?.key ?? ""}`,
    () => get<ListTagResponse>("/sparkdream/rep/v1/tag", paginationParams(pagination)),
    { ttl: 5 * 60_000, swr: true }
  );
}

export async function checkTagExists(tagName: string): Promise<TagExistsResponse> {
  return get<TagExistsResponse>(`/sparkdream/rep/v1/tag_exists/${tagName}`);
}

// ── Season module ──────────────────────────────────────────────────

export async function getCurrentSeason(): Promise<CurrentSeasonResponse> {
  return get<CurrentSeasonResponse>("/sparkdream/season/v1/current_season");
}

export async function getSeasonStats(season: string): Promise<SeasonStatsResponse> {
  return get<SeasonStatsResponse>(`/sparkdream/season/v1/season_stats/${season}`);
}

// A member's profile as a client should show it: the stored record, their
// x/name primary name and trust level, and the profile pointers (bio post,
// links collection, avatar token) that hold right now.
export async function getProfile(address: string): Promise<ProfileResponse> {
  return get<ProfileResponse>(`/sparkdream/season/v1/profile/${address}`);
}

export async function getMemberProfile(address: string): Promise<GetMemberProfileResponse> {
  return get<GetMemberProfileResponse>(`/sparkdream/season/v1/member_profile/${address}`);
}

export async function listAchievements(
  pagination?: PaginationRequest
): Promise<ListAchievementsResponse> {
  return get<ListAchievementsResponse>(
    "/sparkdream/season/v1/achievements",
    paginationParams(pagination)
  );
}

export async function listTitles(
  pagination?: PaginationRequest
): Promise<ListTitlesResponse> {
  return get<ListTitlesResponse>(
    "/sparkdream/season/v1/titles",
    paginationParams(pagination)
  );
}

export async function listQuests(
  pagination?: PaginationRequest
): Promise<ListQuestResponse> {
  return get<ListQuestResponse>(
    "/sparkdream/season/v1/quest",
    paginationParams(pagination)
  );
}

export async function listMemberQuestProgress(
  pagination?: PaginationRequest
): Promise<ListMemberQuestProgressResponse> {
  return get<ListMemberQuestProgressResponse>(
    "/sparkdream/season/v1/member_quest_progress",
    paginationParams(pagination)
  );
}

export async function getSeasonParams(): Promise<SeasonParamsResponse> {
  return get<SeasonParamsResponse>("/sparkdream/season/v1/params");
}

export async function listGuilds(
  pagination?: PaginationRequest
): Promise<ListGuildResponse> {
  return get<ListGuildResponse>(
    "/sparkdream/season/v1/guild",
    paginationParams(pagination)
  );
}

export async function getGuild(id: string): Promise<GetGuildResponse> {
  return get<GetGuildResponse>(`/sparkdream/season/v1/guild/${id}`);
}

export async function listGuildMemberships(
  pagination?: PaginationRequest
): Promise<ListGuildMembershipResponse> {
  return get<ListGuildMembershipResponse>(
    "/sparkdream/season/v1/guild_membership",
    paginationParams(pagination)
  );
}

export async function getGuildMembership(
  member: string
): Promise<GetGuildMembershipResponse> {
  return get<GetGuildMembershipResponse>(
    `/sparkdream/season/v1/guild_membership/${member}`
  );
}

export async function listGuildInvites(
  pagination?: PaginationRequest
): Promise<ListGuildInviteResponse> {
  return get<ListGuildInviteResponse>(
    "/sparkdream/season/v1/guild_invite",
    paginationParams(pagination)
  );
}

export async function listNominations(
  pagination?: PaginationRequest
): Promise<ListNominationsResponse> {
  return get<ListNominationsResponse>(
    "/sparkdream/season/v1/nominations",
    paginationParams(pagination)
  );
}

export async function listNominationSupporters(
  nominationId: string,
  pagination?: PaginationRequest
): Promise<ListNominationSupportersResponse> {
  return get<ListNominationSupportersResponse>(
    `/sparkdream/season/v1/nomination_supporters/${nominationId}`,
    paginationParams(pagination)
  );
}

export async function listRetroRewardHistory(
  season: string,
  pagination?: PaginationRequest
): Promise<ListRetroRewardHistoryResponse> {
  return get<ListRetroRewardHistoryResponse>(
    `/sparkdream/season/v1/retro_reward_history/${season}`,
    paginationParams(pagination)
  );
}

// ── Reveal module ──────────────────────────────────────────────────

export async function getContribution(
  contributionId: string
): Promise<GetContributionResponse> {
  return get<GetContributionResponse>(
    `/sparkdream/reveal/v1/contribution/${contributionId}`
  );
}

export async function listContributions(
  pagination?: PaginationRequest
): Promise<ListContributionsResponse> {
  return get<ListContributionsResponse>(
    "/sparkdream/reveal/v1/contributions",
    paginationParams(pagination)
  );
}

export async function listContributionsByContributor(
  contributor: string,
  pagination?: PaginationRequest
): Promise<ListContributionsResponse> {
  return get<ListContributionsResponse>(
    `/sparkdream/reveal/v1/contributions_by_contributor/${contributor}`,
    paginationParams(pagination)
  );
}

// status is the numeric ContributionStatus value (0..3)
export async function listContributionsByStatus(
  status: string,
  pagination?: PaginationRequest
): Promise<ListContributionsResponse> {
  return get<ListContributionsResponse>(
    `/sparkdream/reveal/v1/contributions_by_status/${status}`,
    paginationParams(pagination)
  );
}

export async function getRevealTranche(
  contributionId: string,
  trancheId: string | number
): Promise<GetTrancheResponse> {
  return get<GetTrancheResponse>(
    `/sparkdream/reveal/v1/tranche/${contributionId}/${trancheId}`
  );
}

export async function getTrancheTally(
  contributionId: string,
  trancheId: string | number
): Promise<GetTrancheTallyResponse> {
  return get<GetTrancheTallyResponse>(
    `/sparkdream/reveal/v1/tranche_tally/${contributionId}/${trancheId}`
  );
}

export async function listTrancheStakes(
  contributionId: string,
  trancheId: string | number,
  pagination?: PaginationRequest
): Promise<ListTrancheStakesResponse> {
  return get<ListTrancheStakesResponse>(
    `/sparkdream/reveal/v1/tranche_stakes/${contributionId}/${trancheId}`,
    paginationParams(pagination)
  );
}

export async function getRevealStake(
  stakeId: string
): Promise<GetStakeDetailResponse> {
  return get<GetStakeDetailResponse>(
    `/sparkdream/reveal/v1/stake_detail/${stakeId}`
  );
}

export async function listStakesByStaker(
  staker: string,
  pagination?: PaginationRequest
): Promise<ListStakesByStakerResponse> {
  return get<ListStakesByStakerResponse>(
    `/sparkdream/reveal/v1/stakes_by_staker/${staker}`,
    paginationParams(pagination)
  );
}

export async function listVerificationVotesByVoter(
  voter: string,
  pagination?: PaginationRequest
): Promise<ListVotesByVoterResponse> {
  return get<ListVotesByVoterResponse>(
    `/sparkdream/reveal/v1/votes_by_voter/${voter}`,
    paginationParams(pagination)
  );
}

export async function getRevealParams(): Promise<RevealParamsResponse> {
  return get<RevealParamsResponse>("/sparkdream/reveal/v1/params");
}

// ── Futarchy module ────────────────────────────────────────────────

export async function getFutarchyMarket(index: string): Promise<GetMarketResponse> {
  return get<GetMarketResponse>(`/sparkdream/futarchy/v1/market/${index}`);
}

export async function listFutarchyMarkets(
  pagination?: PaginationRequest
): Promise<ListMarketResponse> {
  return get<ListMarketResponse>(
    "/sparkdream/futarchy/v1/market",
    paginationParams(pagination)
  );
}

// Current marginal price of a YES or NO share.
//
// Size-specific quotes are not available from this endpoint: the request's
// `amount` field carries `customtype math.Int`, which the grpc-gateway
// refuses to populate from a query string ("field type *math.Int is not
// supported in query parameters", HTTP 400), and any other spelling is
// dropped as an unknown param. Either way the keeper quotes against its
// 1000-unit default (x/futarchy/keeper/query_market_price.go), so
// `shares_out` only ever describes a 1000-unit trade. Callers that need a
// quote for a real size compute it locally — see TradeModal.
export async function getFutarchyMarketPrice(
  marketId: string,
  isYes: boolean
): Promise<GetMarketPriceResponse> {
  const params = new URLSearchParams();
  params.set("is_yes", isYes ? "true" : "false");
  return get<GetMarketPriceResponse>(
    `/sparkdream/futarchy/v1/market/${marketId}/price`,
    params
  );
}

export async function getFutarchyParams(): Promise<FutarchyParamsResponse> {
  return get<FutarchyParamsResponse>("/sparkdream/futarchy/v1/params");
}

// ── Cosmos SDK x/bank ──────────────────────────────────────────────

export interface BankBalance {
  denom: string;
  amount: string;
}

interface AllBalancesResponse {
  balances: BankBalance[];
  pagination: { next_key: string | null; total: string };
}

// All bank balances held by an address. Used by the futarchy page to find
// outstanding YES/NO share denoms (f/{id}/yes, f/{id}/no).
export async function getAllBankBalances(
  address: string,
  pagination?: PaginationRequest
): Promise<AllBalancesResponse> {
  return get<AllBalancesResponse>(
    `/cosmos/bank/v1beta1/balances/${address}`,
    paginationParams(pagination)
  );
}

// ── IBC ────────────────────────────────────────────────────────────

// Channels this chain has with other chains, on every port.
export async function listIbcChannels(
  pagination?: PaginationRequest
): Promise<IbcChannelsResponse> {
  return get<IbcChannelsResponse>(
    "/ibc/core/channel/v1/channels",
    paginationParams(pagination)
  );
}

// The light client behind a channel: its client_state names the chain at the
// other end (07-tendermint chain_id).
export async function getIbcChannelClientState(
  portId: string,
  channelId: string
): Promise<IbcChannelClientStateResponse> {
  return get<IbcChannelClientStateResponse>(
    `/ibc/core/channel/v1/channels/${channelId}/ports/${portId}/client_state`
  );
}

// "Active" while the client can still be updated; an expired client strands
// any transfer sent over its channel until governance revives it.
export async function getIbcClientStatus(clientId: string): Promise<IbcClientStatusResponse> {
  return get<IbcClientStatusResponse>(`/ibc/core/client/v1/client_status/${clientId}`);
}

// ── Federation ─────────────────────────────────────────────────────

export async function listFederationPeers(
  pagination?: PaginationRequest
): Promise<ListPeersResponse> {
  return get<ListPeersResponse>(
    "/sparkdream/federation/v1/list_peers",
    paginationParams(pagination)
  );
}

// Identity-link challenges waiting for this address to confirm. One call
// rather than a per-peer probe: the chain indexes them by claimed address.
export async function listPendingIdentityChallenges(
  claimedAddress: string,
  pagination?: PaginationRequest
): Promise<{ challenges: PendingIdentityChallenge[] }> {
  return get<{ challenges: PendingIdentityChallenge[] }>(
    `/sparkdream/federation/v1/list_pending_identity_challenges/${claimedAddress}`,
    paginationParams(pagination)
  );
}

// Bilateral content/reputation policy for one peer. Registered peers start
// with an empty default policy; the council fills it via MsgUpdatePeerPolicy
// (see the multichain suite's setup_policies.sh).
export async function getFederationPeerPolicy(
  peerId: string
): Promise<GetPeerPolicyResponse> {
  return get<GetPeerPolicyResponse>(
    `/sparkdream/federation/v1/get_peer_policy/${encodeURIComponent(peerId)}`
  );
}

// Module params. The page surfaces several of them: verifier bond
// (min_verifier_bond), the identity-link cap (max_identity_links_per_user),
// and the discounting figures for the reputation card.
export async function getFederationParams(): Promise<FederationParamsResponse> {
  return get<FederationParamsResponse>("/sparkdream/federation/v1/params");
}

// Post-0747637, federation only owns the per-(operator, peer) binding —
// bond/status/slashing moved to x/service. The endpoint and response key
// renamed accordingly. We keep the function name `listFederationBridgeOperators`
// for backwards compatibility with callers that already projected the binding
// shape under the old "bridge_operator" label.
export async function listFederationBridgeOperators(
  pagination?: PaginationRequest
): Promise<ListBridgeOperatorsResponse> {
  return get<ListBridgeOperatorsResponse>(
    "/sparkdream/federation/v1/list_bridge_bindings",
    paginationParams(pagination)
  );
}

export async function listFederatedContent(
  pagination?: PaginationRequest
): Promise<ListFederatedContentResponse> {
  return get<ListFederatedContentResponse>(
    "/sparkdream/federation/v1/list_federated_content",
    paginationParams(pagination)
  );
}

export async function listFederationIdentityLinks(
  pagination?: PaginationRequest
): Promise<ListIdentityLinksResponse> {
  return get<ListIdentityLinksResponse>(
    "/sparkdream/federation/v1/list_identity_links",
    paginationParams(pagination)
  );
}

export async function listFederationOutboundAttestations(
  pagination?: PaginationRequest
): Promise<ListOutboundAttestationsResponse> {
  return get<ListOutboundAttestationsResponse>(
    "/sparkdream/federation/v1/list_outbound_attestations",
    paginationParams(pagination)
  );
}

// One verifier's counter view. Resolves for any address — an address that
// never verified comes back with every counter at "0" — so this cannot be
// used to test whether someone holds the role. That is the x/rep BondedRole
// record (ROLE_TYPE_FEDERATION_VERIFIER), which 404s when they do not.
export async function getFederationVerifierActivity(
  address: string
): Promise<VerifierActivityResponse> {
  return get<VerifierActivityResponse>(
    `/sparkdream/federation/v1/verifier_activity/${address}`
  );
}

// Bridge-operator SPARK pool: balance, cap and today's draw against the
// daily allowance minted from the inflation share.
export async function getFederationOperatorRewardPool(): Promise<OperatorRewardPoolResponse> {
  return get<OperatorRewardPoolResponse>(
    "/sparkdream/federation/v1/operator_reward_pool"
  );
}

// ── Cosmos SDK x/staking · x/distribution · x/bank ─────────────────

// List validators, optionally filtered by bond status. Defaults to BONDED
// (the active set) — callers wanting the full list pass an empty status.
export async function listStakingValidators(
  status: ValidatorStatus | "" = "BOND_STATUS_BONDED",
  pagination?: PaginationRequest
): Promise<ListValidatorsResponse> {
  const params = paginationParams(pagination);
  if (status) params.set("status", status);
  return get<ListValidatorsResponse>(
    "/cosmos/staking/v1beta1/validators",
    params
  );
}

// All delegations from a delegator (one entry per validator they've staked to).
// Returns a 501 on chains without the staking module (treat as empty in caller).
export async function listDelegationsByDelegator(
  delegator: string,
  pagination?: PaginationRequest
): Promise<ListDelegationsResponse> {
  return get<ListDelegationsResponse>(
    `/cosmos/staking/v1beta1/delegations/${delegator}`,
    paginationParams(pagination)
  );
}

// All in-flight unbonding entries for a delegator. Each entry has a
// completion_time — UI counts down to it for the "X days remaining" hint.
export async function listUnbondingsByDelegator(
  delegator: string,
  pagination?: PaginationRequest
): Promise<ListUnbondingsResponse> {
  return get<ListUnbondingsResponse>(
    `/cosmos/staking/v1beta1/delegators/${delegator}/unbonding_delegations`,
    paginationParams(pagination)
  );
}

// Per-validator rewards + total, for the connected delegator. `reward[].amount`
// is a legacy DecCoin string (fractional) — use `decCoinToBaseDenom` to floor
// it to integer base-denom before displaying or comparing.
export async function getDelegatorRewards(
  delegator: string
): Promise<DelegatorRewardsResponse> {
  return get<DelegatorRewardsResponse>(
    `/cosmos/distribution/v1beta1/delegators/${delegator}/rewards`
  );
}

// Commission a validator has earned and not withdrawn. Amounts are legacy
// DecCoin strings like the rewards above; only the operator can withdraw.
export async function getValidatorCommission(
  operatorAddress: string
): Promise<{ commission: { commission: { denom: string; amount: string }[] } }> {
  return get(`/cosmos/distribution/v1beta1/validators/${operatorAddress}/commission`);
}

// Total bonded / not-bonded supply — drives validator voting-power percent.
export async function getStakingPool(): Promise<StakingPoolResponse> {
  return get<StakingPoolResponse>("/cosmos/staking/v1beta1/pool");
}

// Module params — `unbonding_time` powers the unbonding-period hint shown
// on the Undelegate tab. `max_validators` clamps the active set.
export async function getStakingParams(): Promise<StakingParamsResponse> {
  return get<StakingParamsResponse>("/cosmos/staking/v1beta1/params");
}

// Single-denom bank balance — used for the "Available SPARK" summary +
// the Delegate-tab MAX button. Returns `{balance:{denom,amount:"0"}}` for
// addresses with zero balance (LCD doesn't 404).
export async function getBankBalance(
  address: string,
  denom: string
): Promise<BankBalanceResponse> {
  return get<BankBalanceResponse>(
    `/cosmos/bank/v1beta1/balances/${address}/by_denom`,
    new URLSearchParams({ denom })
  );
}

// Fetch all validators across paginated pages. Bonded set is typically
// small (≤200) but spec-compliant chains paginate at 100/page.
export async function listAllValidators(
  status: ValidatorStatus | "" = ""
): Promise<ListValidatorsResponse["validators"]> {
  const out: ListValidatorsResponse["validators"] = [];
  let key: string | undefined;
  // Hard cap iterations to keep a misbehaving LCD from spinning forever.
  for (let i = 0; i < 20; i++) {
    const res = await listStakingValidators(status, {
      limit: "200",
      key,
    });
    out.push(...(res.validators || []));
    key = res.pagination?.next_key || undefined;
    if (!key) break;
  }
  return out;
}

// Fetch all delegations for a delegator across paginated pages.
export async function listAllDelegationsByDelegator(
  delegator: string
): Promise<ListDelegationsResponse["delegation_responses"]> {
  const out: ListDelegationsResponse["delegation_responses"] = [];
  let key: string | undefined;
  for (let i = 0; i < 20; i++) {
    const res = await listDelegationsByDelegator(delegator, {
      limit: "200",
      key,
    });
    out.push(...(res.delegation_responses || []));
    key = res.pagination?.next_key || undefined;
    if (!key) break;
  }
  return out;
}

// ── x/service (chain commit 95a0e38) ─────────────────────────────────

export async function listServiceOperators(
  pagination?: PaginationRequest
): Promise<QueryOperatorsResponse> {
  return get<QueryOperatorsResponse>(
    "/sparkdream/service/v1/operators",
    paginationParams(pagination)
  );
}

export async function listServiceOperatorsByServiceType(
  serviceType: string,
  pagination?: PaginationRequest
): Promise<QueryOperatorsResponse> {
  return get<QueryOperatorsResponse>(
    `/sparkdream/service/v1/operators_by_service_type/${encodeURIComponent(serviceType)}`,
    paginationParams(pagination)
  );
}

export async function getServiceOperator(
  address: string,
  serviceType: string
): Promise<QueryOperatorResponse> {
  return get<QueryOperatorResponse>(
    `/sparkdream/service/v1/operator/${encodeURIComponent(address)}/${encodeURIComponent(serviceType)}`
  );
}

export async function listServiceTypes(
  pagination?: PaginationRequest
): Promise<QueryServiceTypesResponse> {
  return get<QueryServiceTypesResponse>(
    "/sparkdream/service/v1/service_types",
    paginationParams(pagination)
  );
}

export async function getServiceType(
  serviceType: string
): Promise<QueryServiceTypeResponse> {
  return get<QueryServiceTypeResponse>(
    `/sparkdream/service/v1/service_type/${encodeURIComponent(serviceType)}`
  );
}

export async function getServiceReport(
  reportId: string
): Promise<QueryReportResponse> {
  return get<QueryReportResponse>(
    `/sparkdream/service/v1/report/${encodeURIComponent(reportId)}`
  );
}

export async function listReportsByOperator(
  operatorAddress: string,
  serviceType: string,
  pagination?: PaginationRequest
): Promise<QueryReportsByOperatorResponse> {
  return get<QueryReportsByOperatorResponse>(
    `/sparkdream/service/v1/reports_by_operator/${encodeURIComponent(operatorAddress)}/${encodeURIComponent(serviceType)}`,
    paginationParams(pagination)
  );
}

// Latest MsgSubmitCheckpoint of one operator under a service type (chain
// commit 246bf2b). 404 / NotFound when the operator hasn't checkpointed yet.
export async function getServiceCheckpoint(
  operator: string,
  serviceType: string
): Promise<QueryCheckpointResponse> {
  return get<QueryCheckpointResponse>(
    `/sparkdream/service/v1/checkpoint/${encodeURIComponent(operator)}/${encodeURIComponent(serviceType)}`
  );
}

// Every operator's latest checkpoint under a service type, in operator
// address byte order.
export async function listCheckpointsByServiceType(
  serviceType: string,
  pagination?: PaginationRequest
): Promise<QueryCheckpointsByServiceTypeResponse> {
  return get<QueryCheckpointsByServiceTypeResponse>(
    `/sparkdream/service/v1/checkpoints_by_service_type/${encodeURIComponent(serviceType)}`,
    paginationParams(pagination)
  );
}

// ── x/identity (chain commit efcf392) ─────────────────────────────────

export async function getChainIdentity(): Promise<QueryChainIdentityResponse> {
  return get<QueryChainIdentityResponse>(
    "/sparkdream/identity/v1/chain-identity"
  );
}

export async function getIdentityBondDenom(): Promise<QueryBondDenomResponse> {
  return get<QueryBondDenomResponse>("/sparkdream/identity/v1/bond-denom");
}

export async function getIdentityDreamDenom(): Promise<QueryDreamDenomResponse> {
  return get<QueryDreamDenomResponse>("/sparkdream/identity/v1/dream-denom");
}

// Fetch every rep member's address as a Set. Pages through the x/rep Member
// collection — "member" here is the x/rep notion (anyone with a Member
// record), not council seating, matching how the rest of the app uses
// `useIsRepMember` / the "ask a member to invite you" notices.
// Paginate the full member roster. Each RepMember carries its trust_level, so
// callers can filter by trust client-side. The members_by_trust_level LCD
// endpoint works but matches one exact level per query; "level and above"
// filtering would need a query per level, so one cached roster walk is cheaper.
export async function getAllMembers(): Promise<RepMember[]> {
  // Cache the whole pagination walk as one unit; the roster changes rarely.
  return cachedFetch(
    "members|all",
    async () => {
      const members: RepMember[] = [];
      let nextKey: string | null = null;
      do {
        const res: ListMemberResponse = await listRepMembers({
          limit: "500",
          ...(nextKey ? { key: nextKey } : {}),
        });
        for (const m of res.member || []) members.push(m);
        nextKey = res.pagination?.next_key || null;
      } while (nextKey);
      return members;
    },
    { ttl: 5 * 60_000, swr: true }
  );
}

export async function getAllMemberAddresses(): Promise<Set<string>> {
  return new Set((await getAllMembers()).map((m) => m.address));
}

// ---------------------------------------------------------------------------
// x/shield (anonymous actions)
// ---------------------------------------------------------------------------

export async function getShieldedOps(): Promise<ShieldedOpsResponse> {
  return cachedFetch(
    "shield|ops",
    () => get<ShieldedOpsResponse>("/sparkdream/shield/v1/shielded_ops"),
    { ttl: 5 * 60_000 }
  );
}

export async function getShieldEpochInterval(): Promise<number> {
  return cachedFetch(
    "shield|epochInterval",
    async () => {
      const res = await get<{ params: { shield_epoch_interval: string } }>("/sparkdream/shield/v1/params");
      return Number(res.params.shield_epoch_interval);
    },
    { ttl: 10 * 60_000 }
  );
}

// Whether the chain can verify anonymous proofs. Production builds refuse every
// shielded exec until the circuit's verifying key is stored, which only genesis
// or a chain upgrade can do.
export async function hasShieldVerificationKey(): Promise<boolean> {
  return cachedFetch(
    "shield|vk",
    async () => {
      try {
        const res = await get<VerificationKeyResponse>("/sparkdream/shield/v1/verification_key/shield_v1");
        return !!res.verification_key?.vk_bytes;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return false;
        throw err;
      }
    },
    { ttl: 10 * 60_000 }
  );
}

// Uncached: an anonymous proof is bound to the epoch it was made in.
export async function getShieldEpoch(): Promise<ShieldEpochResponse> {
  return get<ShieldEpochResponse>("/sparkdream/shield/v1/shield_epoch");
}

// The whole member trust tree. Anonymous clients fetch all of it and find their
// own leaf locally, so the request says nothing about who is asking. Uncached:
// a proof must use a current root.
export async function getTrustTree(): Promise<TrustTreeResponse> {
  const leaves: TrustTreeLeaf[] = [];
  let first: TrustTreeResponse | null = null;
  let nextKey: string | null = null;
  do {
    const res: TrustTreeResponse = await get<TrustTreeResponse>(
      "/sparkdream/rep/v1/trust_tree",
      paginationParams({ limit: "1000", ...(nextKey ? { key: nextKey } : {}) })
    );
    first ??= res;
    for (const l of res.leaves || []) leaves.push(l);
    nextKey = res.pagination?.next_key || null;
  } while (nextKey);
  return { ...first!, leaves };
}

export async function getAccountNumber(address: string): Promise<string | null> {
  try {
    const res = await get<{ account?: { account_number?: string } }>(
      `/cosmos/auth/v1beta1/accounts/${address}`
    );
    return res.account?.account_number ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

// ── Account keys (multisig awareness) ───────────────────────────────

/** One key of an account's public key, as the auth module renders it. */
export interface AccountPubKey {
  "@type"?: string;
  /** base64 key bytes (single keys). */
  key?: string;
  /** Multisig (LegacyAminoPubKey) only. */
  threshold?: number | string;
  public_keys?: AccountPubKey[];
}

export const MULTISIG_PUBKEY_TYPE = "/cosmos.crypto.multisig.LegacyAminoPubKey";

/**
 * The account's public key, or null while the chain has none on record: a
 * key is only stored once the account has signed a transaction, so a fresh
 * multisig shows as null until its first multisigned tx.
 */
export async function getAccountPubKey(address: string): Promise<AccountPubKey | null> {
  try {
    const res = await get<{ account?: { pub_key?: AccountPubKey | null } }>(
      `/cosmos/auth/v1beta1/accounts/${address}`
    );
    return res.account?.pub_key ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

