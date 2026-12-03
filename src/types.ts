export type MatchType = 'contains' | 'exact' | 'any';

export interface Stats {
  total_sent: number;
  sent_7d: number;
  failed_7d: number;
  moderated_7d?: number;
}

export interface Referral {
  code: string | null;
  link: string | null;
  bonus: number;
  bonus_max: number;
  per_invite: number;
  invited: number;
}

/** The free plan, as the server counts it. */
export interface Plan {
  replies_used: number;
  replies_limit: number;
  replies_hard_limit: number;
  replies_base: number;
  state: 'ok' | 'notice' | 'grace' | 'stopped';
  resets_at: string;
  active_automations: number;
  automations_limit: number;
  referral: Referral;
  asked_for_more: boolean;
}

export interface User {
  id: string;
  /** One-way hash of the user id, for product analytics. Never the id itself. */
  analytics_id: string;
  email: string;
  name: string | null;
  picture_url: string | null;
}

/** Signed in with Google; account is null until Instagram is connected. */
export interface Session {
  user: User;
  account: Me | null;
}

export type RepliesWanted = '3000' | '5000' | '10000' | 'more';

export interface Me {
  ig_user_id: string;
  analytics_id: string;
  username: string;
  name: string | null;
  profile_picture_url: string | null;
  token_expires_at: string;
  webhook_subscribed: boolean;
  webhook_error: string | null;
  token_invalid: boolean;
  stats: Stats;
  plan: Plan;
  safety: Safety;
}

export interface Media {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  thumbnail_url?: string;
  media_url?: string;
  permalink?: string;
  timestamp: string;
}

/** What an automation does: answer, or (a spam filter) hide or delete the comment. */
export type Action = 'reply' | 'hide' | 'delete';
/** What a spam filter catches besides its words. */
export type Catch = 'links' | 'mentions' | 'repeats' | 'blocked';

/** Where an automation listens. */
export type AppliesTo = 'comments' | 'dms' | 'both' | 'story_replies' | 'story_mentions';

export interface Rule {
  id: string;
  name: string;
  media_id: string | null;
  media_label: string | null;
  media_thumbnail_url: string | null;
  match_type: MatchType;
  applies_to: AppliesTo;
  keywords: string[];
  dm_message: string;
  public_reply: string | null;
  enabled: boolean;
  /** Answer each person once with this automation. */
  once_per_person: boolean;
  action: Action;
  catches: Catch[];
  /** Replies sent, or for a spam filter, comments removed. */
  sent_count: number;
  created_at: string;
}

export interface RuleInput {
  name: string;
  media_id: string | null;
  media_label: string | null;
  media_thumbnail_url: string | null;
  match_type: MatchType;
  applies_to: AppliesTo;
  keywords: string;
  dm_message: string;
  public_reply: string;
  once_per_person: boolean;
  action: Action;
  catches: Catch[];
}

/** Spam control for every automation on the account. */
export interface Safety {
  reply_cooldown_minutes: number;
  blocked_words: string[];
  blocked_users: string[];
}

export interface Activity {
  id: number;
  rule_id: string | null;
  rule_name: string | null;
  comment_id: string;
  source: 'comment' | 'dm' | 'story' | 'mention';
  media_id: string | null;
  username: string | null;
  comment_text: string | null;
  /**
   * skipped: spam control held the reply back. hidden/deleted: moderation removed the
   * comment (unhidden: shown again). error says why.
   */
  status: 'sent' | 'failed' | 'skipped' | 'hidden' | 'deleted' | 'unhidden';
  error: string | null;
  created_at: string;
}

export interface TestResult {
  matched: boolean;
  rule: Rule | null;
  dm: string | null;
  public_reply: string | null;
}
