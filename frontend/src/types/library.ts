export interface Library {
  id: number;
  name: string;
  path: string;
  created_at: string;
  last_scanned_at: string | null;
  file_count: number;
}
