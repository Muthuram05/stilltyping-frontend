import type { ReactNode } from 'react';
import { PREVIEW_USERNAME, renderMessage } from '../format';
import { Icon } from '../icons';
import type { AppliesTo } from '../types';

export interface Profile {
  username: string;
  picture: string | null;
}

interface Props {
  profile: Profile;
  appliesTo: AppliesTo;
  /** What the follower writes: the first keyword, or a stand-in when anything matches. */
  asked: string;
  dm: string;
  publicReply: string;
  reelThumb: string | null;
  reelLabel: string | null;
}

function Avatar({ profile, size = 24 }: { profile: Profile; size?: number }) {
  return profile.picture ? (
    <img className="ip-ava" src={profile.picture} alt="" width={size} height={size} />
  ) : (
    <span className="ip-ava ip-ava-fallback" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {profile.username.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Phone({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="ip">
      <div className="ip-phone">
        <div className="ip-screen">
          <div className="ip-status"><span>9:41</span><span className="ip-island" /><span className="ip-sys"><i /><i /><i /><b /></span></div>
          {children}
          <span className="ip-home" />
        </div>
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/**
 * The review step: what a follower sees on Instagram once this automation runs, drawn
 * with the signed-in account's own picture and @handle.
 */
export default function InstaPreview({ profile, appliesTo, asked, dm, publicReply, reelThumb, reelLabel }: Props) {
  const fan = PREVIEW_USERNAME;
  const message = renderMessage(dm || 'Your DM shows here.');
  const onComments = appliesTo === 'comments' || appliesTo === 'both';
  const story = appliesTo === 'story_replies' || appliesTo === 'story_mentions';

  return (
    <div className="ip-row" aria-label="Preview on Instagram">
      {onComments && (
        <Phone label="On your reel">
          <div className="ip-reel" style={reelThumb ? { backgroundImage: `url(${reelThumb})` } : undefined}>
            {!reelThumb && <span className="ip-reel-any">{reelLabel ?? 'Any of your reels and posts'}</span>}
            <div className="ip-reel-user"><Avatar profile={profile} size={22} /><b>{profile.username}</b></div>
          </div>
          <div className="ip-sheet">
            <span className="ip-grab" />
            <p className="ip-sheet-title">Comments</p>
            <div className="ip-comment">
              <span className="ip-ava ip-ava-fallback ip-fan" style={{ width: 24, height: 24, fontSize: 10 }}>Y</span>
              <p><b>{fan}</b> {asked}<small>now · Reply</small></p>
            </div>
            {publicReply.trim() && (
              <div className="ip-comment ip-reply">
                <Avatar profile={profile} size={20} />
                <p><b>{profile.username}</b> {renderMessage(publicReply)}<small>now · Author</small></p>
              </div>
            )}
          </div>
        </Phone>
      )}

      {appliesTo === 'story_replies' && (
        <Phone label="On your story">
          <div className="ip-story">
            <span className="ip-story-bars"><i className="on" /><i /></span>
            <div className="ip-story-user"><Avatar profile={profile} size={22} /><b>{profile.username}</b><small>2h</small></div>
            <span className="ip-story-art">Your story</span>
            <div className="ip-story-reply"><span>{asked}</span><Icon name="heart" size={14} /></div>
          </div>
        </Phone>
      )}
      {appliesTo === 'story_mentions' && (
        <Phone label="On their story">
          <div className="ip-story ip-story-theirs">
            <span className="ip-story-bars"><i className="on" /></span>
            <div className="ip-story-user">
              <span className="ip-ava ip-ava-fallback ip-fan" style={{ width: 22, height: 22, fontSize: 9 }}>Y</span>
              <b>{fan}</b><small>now</small>
            </div>
            <span className="ip-story-art">Their story</span>
            <span className="ip-mention">@{profile.username}</span>
          </div>
        </Phone>
      )}

      <Phone label="In their DMs">
        <div className="ip-dm-head">
          <Icon name="chevronLeft" size={18} />
          <Avatar profile={profile} size={28} />
          <span><b>{profile.username}</b><small>Business chat</small></span>
        </div>
        <div className="ip-thread">
          <div className="ip-hero">
            <Avatar profile={profile} size={52} />
            <b>{profile.username}</b>
            <small>Instagram</small>
          </div>
          {appliesTo === 'comments' ? (
            <p className="ip-context">Replied to your comment “{asked}”</p>
          ) : appliesTo === 'story_mentions' ? (
            <>
              <p className="ip-context">Mentioned you in their story</p>
              <span className="ip-story-thumb ip-story-theirs" aria-hidden="true" />
            </>
          ) : (
            <>
              {story && <p className="ip-context">Replied to your story</p>}
              {story && <span className="ip-story-thumb" aria-hidden="true" />}
              <p className="ip-mine">{asked}</p>
            </>
          )}
          <div className="ip-theirs-row">
            <Avatar profile={profile} size={20} />
            <p className="ip-theirs">{message}</p>
          </div>
        </div>
        <div className="ip-compose"><span className="ip-cam"><Icon name="camera" size={13} /></span>Message…</div>
      </Phone>
    </div>
  );
}
