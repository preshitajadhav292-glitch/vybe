// Row types mirror supabase/migrations. Both database drivers return exactly these shapes.
export type Visibility = "public" | "followers" | "private";
export type RoomRole = "host" | "moderator" | "listener";
export type QueueStatus = "suggested" | "queued" | "playing" | "played" | "dismissed";
export type PostKind = "listening" | "favourite" | "discovery" | "playlist" | "recommendation" | "dna" | "milestone" | "room";

export type Profile = {
  id: string; username: string; display_name: string; avatar_url: string | null; hue: number;
  visibility: Visibility; show_listening: boolean; match_opt_in: boolean; onboarded_at: string | null; created_at: string;
};
export type ProfileDetails = { user_id: string; bio: string; location: string };
export type Preferences = { user_id: string; favourite_genres: string[]; favourite_artists: string[]; updated_at: string };
export type ConnectedAccount = { user_id: string; provider: "apple"; storefront: string | null; can_play: boolean; connected_at: string };
export type Follow = { follower_id: string; following_id: string; status: "accepted" | "pending"; created_at: string };
export type Block = { blocker_id: string; blocked_id: string; created_at: string };
export type Artist = { id: string; provider: string; name: string; genres: string[]; artwork_url: string | null };
export type Album = { id: string; provider: string; title: string; artist_id: string | null; artist_name: string; year: number | null; artwork_url: string | null };
export type Song = {
  id: string; provider: "demo" | "apple" | "audius" | "youtube"; title: string; artist_name: string; artist_id: string | null;
  album_name: string | null; album_id: string | null; artwork_url: string | null; duration_ms: number;
  genres: string[]; year: number | null; url: string | null;
  /** Set by the database. YouTube details older than 30 days are fetched again. */
  updated_at?: string;
};
export type HistoryRow = { id: string; user_id: string; song_id: string; room_id: string | null; listened_ms: number; played_at: string };
export type NowPlaying = { user_id: string; song_id: string; room_id: string | null; updated_at: string };
export type SavedSong = { user_id: string; song_id: string; created_at: string };
export type Recommendation = { user_id: string; song_id: string; category: string; reason: string; feedback: "like" | "dislike" | null; created_at: string };
export type Personality = { user_id: string; headline: string; summary: string; source: "rules" | "ai"; taste: Taste; computed_at: string };
export type Room = {
  id: string; host_id: string; title: string; description: string; is_private: boolean; queue_mode: "open" | "suggest"; hue: number;
  current_item_id: string | null; current_song_id: string | null; is_playing: boolean; started_at: string | null; paused_ms: number;
  member_count: number; /** Part of the live channel's name. It changes when someone is removed. */ live_epoch: number; last_active_at: string; ended_at: string | null; created_at: string;
};
export type RoomInvite = { room_id: string; code: string; created_at: string; expires_at: string };
export type Participant = { room_id: string; user_id: string; role: RoomRole; muted: boolean; joined_at: string; last_seen_at: string };
export type QueueItem = { id: string; room_id: string; song_id: string; added_by: string | null; status: QueueStatus; position: number; vote_count: number; /** People whose browser couldn't play it. */ unplayable_for: string[]; created_at: string };
export type QueueVote = { item_id: string; user_id: string };
export type Conversation = { id: string; last_message_at: string; created_at: string };
export type ConversationMember = { conversation_id: string; user_id: string; last_read_at: string };
export type Message = {
  id: string; room_id: string | null; conversation_id: string | null; author_id: string; body: string;
  song_id: string | null; deleted_at: string | null; created_at: string;
};
export type MessageReaction = { message_id: string; user_id: string; emoji: string; created_at: string };
export type Playlist = { id: string; owner_id: string; title: string; description: string; is_public: boolean; hue: number; created_at: string; updated_at: string };
export type Collaborator = { playlist_id: string; user_id: string; created_at: string };
export type PlaylistSong = { id: string; playlist_id: string; song_id: string; added_by: string | null; position: number; created_at: string };
export type Post = {
  id: string; author_id: string; kind: PostKind; body: string; song_id: string | null; playlist_id: string | null; room_id: string | null;
  payload: Record<string, unknown>; like_count: number; comment_count: number; created_at: string;
};
export type PostLike = { post_id: string; user_id: string; emoji: string; created_at: string };
export type PostComment = { id: string; post_id: string; author_id: string; body: string; created_at: string };
export type Notification = { id: string; user_id: string; actor_id: string | null; type: string; data: Record<string, string>; read_at: string | null; created_at: string };
export type Report = { id: string; reporter_id: string; target_type: "message" | "post" | "user" | "room" | "comment"; target_id: string; reason: string; created_at: string };

/** A compact, shareable summary of someone's taste. Weights are 0..1 and never include individual plays. */
export type Taste = {
  genres: Record<string, number>; artists: Record<string, number>; moods: Record<string, number>;
  hours: number[]; discovery: number; plays: number;
};

export type Tables = {
  profiles: Profile; profile_details: ProfileDetails; user_preferences: Preferences; connected_music_accounts: ConnectedAccount;
  follows: Follow; blocks: Block; artists: Artist; albums: Album; songs: Song; listening_history: HistoryRow; now_playing: NowPlaying;
  saved_songs: SavedSong; recommendations: Recommendation; music_personality: Personality; listening_rooms: Room; room_invites: RoomInvite;
  room_participants: Participant; room_queue: QueueItem; queue_votes: QueueVote; conversations: Conversation; conversation_members: ConversationMember;
  messages: Message; message_reactions: MessageReaction; playlists: Playlist; playlist_collaborators: Collaborator; playlist_songs: PlaylistSong;
  social_posts: Post; post_likes: PostLike; post_comments: PostComment; notifications: Notification; reports: Report;
};
export type TableName = keyof Tables;
