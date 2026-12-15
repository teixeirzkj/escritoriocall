import type { AvatarConfig } from "./avatar";
import type { ProximityMode } from "./game/proximity";

export type AppRole = "user" | "admin";
export type OfficeRole = "member" | "moderator" | "owner";

export interface Profile {
  id: string;
  display_name: string;
  avatar_id: string | null;
  avatar_config: AvatarConfig | null;
  photo_url: string | null;
  role: AppRole;
  /** Id da pessoa na Comunidade (Academy Connect). null = entrou por conta/convite. */
  academy_sub: string | null;
  /** Slug do adicional da Comunidade usado no último acesso (para a conferência). */
  academy_feature: string | null;
  /** Última conferência de acesso na Comunidade (janela de 24 h). */
  academy_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AvatarPreset {
  id: string;
  name: string;
  description: string | null;
  preset: AvatarConfig;
  sort_order: number;
}

export interface Office {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  map_key: string;
  is_public: boolean;
  proximity_radius: number;
  proximity_mode: ProximityMode;
  max_online: number;
  /** Configuração do mapa gerado (null = mapa clássico). */
  layout: unknown;
  logo_url: string | null;
  /** Limite de usuários (null = sem limite). */
  max_members: number | null;
  /** Jogos em grupo (Gartic, Stop, Esconde-esconde) ligados. */
  party_games?: boolean;
  /** Empresa da Comunidade vinculada a esta sede (Academy Connect), ou null. */
  academy_company_id?: string | null;
  /** Acesso da sede suspenso pela Comunidade (webhook access.revoked). */
  academy_suspended?: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfficeMember {
  office_id: string;
  user_id: string;
  role: OfficeRole;
  banned: boolean;
  joined_at: string;
}

export interface Room {
  id: string;
  office_id: string;
  zone_key: string;
  name: string;
  capacity: number;
  is_private: boolean;
  theme: string | null;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  office_id: string;
  room_id: string | null;
  recipient_id: string | null;
  sender_id: string;
  body: string;
  created_at: string;
  sender?: { display_name: string; avatar_config: AvatarConfig | null } | null;
}

export interface UserSettings {
  user_id: string;
  mic_on_join: boolean;
  cam_on_join: boolean;
  audio_input_id: string | null;
  video_input_id: string | null;
  audio_output_id: string | null;
  master_volume: number;
  show_names: boolean;
}

/** Sala como enviada ao cliente do escritório. */
export interface RoomInfo {
  id: string;
  zoneKey: string;
  name: string;
  capacity: number;
  isPrivate: boolean;
  /** O usuário atual tem acesso (pública, convidado ou gestor). */
  canAccess: boolean;
  /** Sala trancada por esta pessoa (id), ou null. */
  lockedBy: string | null;
  /** Identidade visual (placa e banner com logo). */
  theme: string | null;
  /** Logo do setor (enviada no painel). */
  logoUrl: string | null;
}
