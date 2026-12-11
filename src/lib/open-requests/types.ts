/** One question of the published application form (shared when track_id is null, else one department's). */
export interface Question {
  id: string;
  track_id: string | null;
  position: number;
  kind: "short_text" | "long_text" | "single_choice" | "multi_choice" | "yes_no" | "url";
  label: string;
  help_text: string;
  required: boolean;
  options: string[];
  max_length: number | null;
}

export interface OpenTrack {
  id: string;
  /** The department's name, shown to applicants. */
  name: string;
  description: string;
}

/** Everything the open request form needs from the round that is open now. */
export interface OpenForm {
  cycle: { id: string; name: string };
  formVersionId: string;
  noticeVersion: string;
  tracks: OpenTrack[];
  shared: Question[];
  byTrack: Record<string, Question[]>;
}
