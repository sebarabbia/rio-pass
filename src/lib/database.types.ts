// Generado desde Supabase (proyecto rio-pass) con `npm run db:types` después de cada migración.
// OJO: el generador no sabe qué columnas de las funciones pueden venir en null; esos "| null"
// de la sección Functions se agregan a mano (revisar el diff al regenerar).
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      access_scans: {
        Row: {
          card_id: string | null
          client_id: string | null
          created_at: string
          device: string | null
          event_id: string
          id: number
          late_fee: number | null
          method: Database["public"]["Enums"]["scan_method"]
          offline: boolean
          raw_value: string | null
          reason: string | null
          response: Json | null
          result: Database["public"]["Enums"]["scan_result"]
          scanned_by: string | null
          ticket_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          card_id?: string | null
          client_id?: string | null
          created_at?: string
          device?: string | null
          event_id: string
          id?: never
          late_fee?: number | null
          method: Database["public"]["Enums"]["scan_method"]
          offline?: boolean
          raw_value?: string | null
          reason?: string | null
          response?: Json | null
          result: Database["public"]["Enums"]["scan_result"]
          scanned_by?: string | null
          ticket_id?: string | null
          user_id?: string | null
        }
        Update: {
          card_id?: string | null
          client_id?: string | null
          created_at?: string
          device?: string | null
          event_id?: string
          id?: never
          late_fee?: number | null
          method?: Database["public"]["Enums"]["scan_method"]
          offline?: boolean
          raw_value?: string | null
          reason?: string | null
          response?: Json | null
          result?: Database["public"]["Enums"]["scan_result"]
          scanned_by?: string | null
          ticket_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_scans_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "nfc_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_scans_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_scans_scanned_by_fkey"
            columns: ["scanned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_scans_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_scans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      attendances: {
        Row: {
          created_at: string
          event_id: string
          first_scan_id: number | null
          method: Database["public"]["Enums"]["scan_method"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          first_scan_id?: number | null
          method: Database["public"]["Enums"]["scan_method"]
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          first_scan_id?: number | null
          method?: Database["public"]["Enums"]["scan_method"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendances_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendances_first_scan_id_fkey"
            columns: ["first_scan_id"]
            isOneToOne: false
            referencedRelation: "access_scans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendances_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_outbox: {
        Row: {
          created_at: string
          id: string
          kind: string
          order_id: string | null
          sent_at: string | null
          status: string
          ticket_id: string | null
          ticket_ids: string[] | null
          to_email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          order_id?: string | null
          sent_at?: string | null
          status?: string
          ticket_id?: string | null
          to_email: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          order_id?: string | null
          sent_at?: string | null
          status?: string
          ticket_id?: string | null
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_outbox_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      door_devices: {
        Row: {
          device: string
          event_id: string
          first_seen_at: string
          last_seen_at: string
          pending: number
          tickets: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          device: string
          event_id: string
          first_seen_at?: string
          last_seen_at?: string
          pending?: number
          tickets?: number
          user_id?: string | null
        }
        Update: {
          device?: string
          event_id?: string
          first_seen_at?: string
          last_seen_at?: string
          pending?: number
          tickets?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "door_devices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "door_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_secrets: {
        Row: {
          description: string
          event_id: string
          flyer_path: string | null
          flyer_square_path: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          description?: string
          event_id: string
          flyer_path?: string | null
          flyer_square_path?: string | null
          name: string
        }
        Update: {
          description?: string
          event_id?: string
          flyer_path?: string | null
          flyer_square_path?: string | null
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_secrets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          is_test: boolean
          service_fee_percent: number
          attendance_points: number
          capacity: number | null
          created_at: string
          created_by: string | null
          description: string
          ends_at: string | null
          flyer_path: string | null
          flyer_square_path: string | null
          hint: string | null
          id: string
          is_locked: boolean
          name: string
          published_at: string | null
          rrpp_invite_quota: number
          rrpp_total_cap: number | null
          season_id: string | null
          slug: string
          starts_at: string
          status: Database["public"]["Enums"]["event_status"]
          updated_at: string
          venue: string
        }
        ComputedFields: never
        Insert: {
          is_test?: boolean
          service_fee_percent?: number
          attendance_points?: number
          capacity?: number | null
          created_at?: string
          created_by?: string | null
          description?: string
          ends_at?: string | null
          flyer_path?: string | null
          flyer_square_path?: string | null
          hint?: string | null
          id?: string
          is_locked?: boolean
          name: string
          published_at?: string | null
          rrpp_invite_quota?: number
          rrpp_total_cap?: number | null
          season_id?: string | null
          slug: string
          starts_at: string
          status?: Database["public"]["Enums"]["event_status"]
          updated_at?: string
          venue?: string
        }
        Update: {
          is_test?: boolean
          service_fee_percent?: number
          attendance_points?: number
          capacity?: number | null
          created_at?: string
          created_by?: string | null
          description?: string
          ends_at?: string | null
          flyer_path?: string | null
          flyer_square_path?: string | null
          hint?: string | null
          id?: string
          is_locked?: boolean
          name?: string
          published_at?: string | null
          rrpp_invite_quota?: number
          rrpp_total_cap?: number | null
          season_id?: string | null
          slug?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["event_status"]
          updated_at?: string
          venue?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      nfc_cards: {
        Row: {
          assigned_at: string | null
          assigned_by: string | null
          blocked_at: string | null
          blocked_reason: string | null
          card_type: Database["public"]["Enums"]["nfc_card_type"]
          created_at: string
          id: string
          key_version: number
          label: string | null
          last_counter: number
          last_tap_at: string | null
          status: Database["public"]["Enums"]["nfc_card_status"]
          uid: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_by?: string | null
          blocked_at?: string | null
          blocked_reason?: string | null
          card_type?: Database["public"]["Enums"]["nfc_card_type"]
          created_at?: string
          id?: string
          key_version?: number
          label?: string | null
          last_counter?: number
          last_tap_at?: string | null
          status?: Database["public"]["Enums"]["nfc_card_status"]
          uid: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          assigned_at?: string | null
          assigned_by?: string | null
          blocked_at?: string | null
          blocked_reason?: string | null
          card_type?: Database["public"]["Enums"]["nfc_card_type"]
          created_at?: string
          id?: string
          key_version?: number
          label?: string | null
          last_counter?: number
          last_tap_at?: string | null
          status?: Database["public"]["Enums"]["nfc_card_status"]
          uid?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nfc_cards_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nfc_cards_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          service_fee: number
          id: number
          name: string
          order_id: string
          product_id: string | null
          quantity: number
          ticket_type_id: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          service_fee?: number
          id?: never
          name: string
          order_id: string
          product_id?: string | null
          quantity: number
          ticket_type_id?: string | null
          unit_price: number
        }
        Update: {
          service_fee?: number
          id?: never
          name?: string
          order_id?: string
          product_id?: string | null
          quantity?: number
          ticket_type_id?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_ticket_type_id_fkey"
            columns: ["ticket_type_id"]
            isOneToOne: false
            referencedRelation: "ticket_types"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          friend_code: string | null
          service_fee: number
          attention: string | null
          created_at: string
          currency: string
          delivered_at: string | null
          delivered_by: string | null
          discount: number
          event_id: string | null
          expires_at: string | null
          id: string
          kind: Database["public"]["Enums"]["order_kind"]
          mp_checked_at: string | null
          mp_preference_id: string | null
          number: string
          paid_at: string | null
          pickup_code: string | null
          redemption_id: string | null
          status: Database["public"]["Enums"]["order_status"]
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          friend_code?: string | null
          service_fee?: number
          attention?: string | null
          created_at?: string
          currency?: string
          delivered_at?: string | null
          delivered_by?: string | null
          discount?: number
          event_id?: string | null
          expires_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["order_kind"]
          mp_checked_at?: string | null
          mp_preference_id?: string | null
          number?: string
          paid_at?: string | null
          pickup_code?: string | null
          redemption_id?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          friend_code?: string | null
          service_fee?: number
          attention?: string | null
          created_at?: string
          currency?: string
          delivered_at?: string | null
          delivered_by?: string | null
          discount?: number
          event_id?: string | null
          expires_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["order_kind"]
          mp_checked_at?: string | null
          mp_preference_id?: string | null
          number?: string
          paid_at?: string | null
          pickup_code?: string | null
          redemption_id?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_delivered_by_fkey"
            columns: ["delivered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_redemption_id_fkey"
            columns: ["redemption_id"]
            isOneToOne: false
            referencedRelation: "reward_redemptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          order_id: string
          provider: string
          provider_payment_id: string | null
          provider_preference_id: string | null
          raw: Json | null
          status: Database["public"]["Enums"]["payment_status"]
          status_detail: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          id?: string
          order_id: string
          provider?: string
          provider_payment_id?: string | null
          provider_preference_id?: string | null
          raw?: Json | null
          status?: Database["public"]["Enums"]["payment_status"]
          status_detail?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          order_id?: string
          provider?: string
          provider_payment_id?: string | null
          provider_preference_id?: string | null
          raw?: Json | null
          status?: Database["public"]["Enums"]["payment_status"]
          status_detail?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      points_ledger: {
        Row: {
          created_at: string
          created_by: string | null
          event_id: string | null
          id: number
          note: string | null
          order_id: string | null
          points: number
          reason: Database["public"]["Enums"]["points_reason"]
          redemption_id: string | null
          season_id: string
          ticket_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          id?: never
          note?: string | null
          order_id?: string | null
          points: number
          reason: Database["public"]["Enums"]["points_reason"]
          redemption_id?: string | null
          season_id: string
          ticket_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          id?: never
          note?: string | null
          order_id?: string | null
          points?: number
          reason?: Database["public"]["Enums"]["points_reason"]
          redemption_id?: string | null
          season_id?: string
          ticket_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_redemption_id_fkey"
            columns: ["redemption_id"]
            isOneToOne: false
            referencedRelation: "reward_redemptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      points_rules: {
        Row: {
          asistencia: number
          asistencia_perfecta: number
          compra: number
          id: boolean
          invitado_rrpp: number
          qr_extra: number
          racha_2: number
          racha_3: number
          racha_4: number
          racha_5: number
          registro: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          asistencia?: number
          asistencia_perfecta?: number
          compra?: number
          id?: boolean
          invitado_rrpp?: number
          qr_extra?: number
          racha_2?: number
          racha_3?: number
          racha_4?: number
          racha_5?: number
          registro?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          asistencia?: number
          asistencia_perfecta?: number
          compra?: number
          id?: boolean
          invitado_rrpp?: number
          qr_extra?: number
          racha_2?: number
          racha_3?: number
          racha_4?: number
          racha_5?: number
          registro?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "points_rules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          image_path: string | null
          is_active: boolean
          name: string
          points_reward: number
          price: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          name: string
          points_reward?: number
          price: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          name?: string
          points_reward?: number
          price?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          is_test: boolean
          avatar_path: string | null
          created_at: string
          email: string | null
          full_name: string
          id: string
          instagram: string | null
          manager_id: string | null
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          is_test?: boolean
          avatar_path?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id: string
          instagram?: string | null
          manager_id?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          is_test?: boolean
          avatar_path?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          instagram?: string | null
          manager_id?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_redemptions: {
        Row: {
          cancelled_at: string | null
          cancelled_by: string | null
          code: string
          created_at: string
          delivered_at: string | null
          delivered_by: string | null
          discount_percent: number | null
          event_id: string | null
          id: string
          kind: Database["public"]["Enums"]["reward_kind"]
          name: string
          order_id: string | null
          parent_id: string | null
          points: number
          reward_id: string | null
          status: Database["public"]["Enums"]["redemption_status"]
          ticket_id: string | null
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          code?: string
          created_at?: string
          delivered_at?: string | null
          delivered_by?: string | null
          discount_percent?: number | null
          event_id?: string | null
          id?: string
          kind: Database["public"]["Enums"]["reward_kind"]
          name: string
          order_id?: string | null
          parent_id?: string | null
          points?: number
          reward_id?: string | null
          status?: Database["public"]["Enums"]["redemption_status"]
          ticket_id?: string | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          code?: string
          created_at?: string
          delivered_at?: string | null
          delivered_by?: string | null
          discount_percent?: number | null
          event_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["reward_kind"]
          name?: string
          order_id?: string | null
          parent_id?: string | null
          points?: number
          reward_id?: string | null
          status?: Database["public"]["Enums"]["redemption_status"]
          ticket_id?: string | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reward_redemptions_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_delivered_by_fkey"
            columns: ["delivered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "reward_redemptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: false
            referencedRelation: "rewards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rewards: {
        Row: {
          caja_weight: number
          created_at: string
          description: string
          discount_percent: number | null
          id: string
          is_active: boolean
          kind: Database["public"]["Enums"]["reward_kind"]
          name: string
          photo_path: string | null
          points: number
          sort_order: number
          stock: number | null
          updated_at: string
          window_end: string | null
          window_start: string | null
        }
        ComputedFields: never
        Insert: {
          caja_weight?: number
          created_at?: string
          description?: string
          discount_percent?: number | null
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["reward_kind"]
          name: string
          photo_path?: string | null
          points: number
          sort_order?: number
          stock?: number | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Update: {
          caja_weight?: number
          created_at?: string
          description?: string
          discount_percent?: number | null
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["reward_kind"]
          name?: string
          photo_path?: string | null
          points?: number
          sort_order?: number
          stock?: number | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Relationships: []
      }
      rrpp_event_access: {
        Row: {
          enabled: boolean
          event_id: string
          extra: number
          quota: number | null
          rrpp_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          event_id: string
          extra?: number
          quota?: number | null
          rrpp_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          event_id?: string
          extra?: number
          quota?: number | null
          rrpp_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rrpp_event_access_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rrpp_event_access_rrpp_id_fkey"
            columns: ["rrpp_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rrpp_event_access_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rrpp_passes: {
        Row: {
          code: string
          created_at: string
          id: string
          season_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          id?: string
          season_id?: string | null
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          season_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rrpp_passes_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rrpp_passes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rrpp_story_checks: {
        Row: {
          event_id: string
          marked_at: string
          marked_by: string | null
          rrpp_id: string
          story: number
        }
        ComputedFields: never
        Insert: {
          event_id: string
          marked_at?: string
          marked_by?: string | null
          rrpp_id: string
          story: number
        }
        Update: {
          event_id?: string
          marked_at?: string
          marked_by?: string | null
          rrpp_id?: string
          story?: number
        }
        Relationships: [
          {
            foreignKeyName: "rrpp_story_checks_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rrpp_story_checks_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rrpp_story_checks_rrpp_id_fkey"
            columns: ["rrpp_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      seasons: {
        Row: {
          created_at: string
          ends_on: string
          id: string
          is_current: boolean
          name: string
          starts_on: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_on: string
          id?: string
          is_current?: boolean
          name: string
          starts_on: string
        }
        Update: {
          created_at?: string
          ends_on?: string
          id?: string
          is_current?: boolean
          name?: string
          starts_on?: string
        }
        Relationships: []
      }
      friend_links: {
        Row: { code: string; created_at: string; percent: number; ticket_type_id: string }
        ComputedFields: never
        Insert: { code: string; created_at?: string; percent: number; ticket_type_id: string }
        Update: { code?: string; created_at?: string; percent?: number; ticket_type_id?: string }
        Relationships: [
          {
            foreignKeyName: "friend_links_ticket_type_id_fkey"
            columns: ["ticket_type_id"]
            isOneToOne: true
            referencedRelation: "ticket_types"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_types: {
        Row: {
          friend_percent: number | null
          sale_paused: boolean
          created_at: string
          currency: string
          description: string | null
          event_id: string
          id: string
          is_active: boolean
          kind: Database["public"]["Enums"]["ticket_type_kind"]
          late_fee: number | null
          name: string
          price: number
          quantity: number | null
          sales_end_at: string | null
          sales_start_at: string | null
          sort_order: number
          updated_at: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          friend_percent?: number | null
          sale_paused?: boolean
          created_at?: string
          currency?: string
          description?: string | null
          event_id: string
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["ticket_type_kind"]
          late_fee?: number | null
          name: string
          price?: number
          quantity?: number | null
          sales_end_at?: string | null
          sales_start_at?: string | null
          sort_order?: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          friend_percent?: number | null
          sale_paused?: boolean
          created_at?: string
          currency?: string
          description?: string | null
          event_id?: string
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["ticket_type_kind"]
          late_fee?: number | null
          name?: string
          price?: number
          quantity?: number | null
          sales_end_at?: string | null
          sales_start_at?: string | null
          sort_order?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ticket_types_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          code: string
          created_at: string
          event_id: string
          holder_email: string | null
          holder_name: string | null
          holder_phone: string | null
          id: string
          issued_by: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_id: string | null
          order_position: number | null
          rrpp_id: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          ticket_type_id: string | null
          transferred_at: string | null
          updated_at: string
          used_at: string | null
          used_by: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          event_id: string
          holder_email?: string | null
          holder_name?: string | null
          holder_phone?: string | null
          id?: string
          issued_by?: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_id?: string | null
          order_position?: number | null
          rrpp_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          ticket_type_id?: string | null
          transferred_at?: string | null
          updated_at?: string
          used_at?: string | null
          used_by?: string | null
          user_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          event_id?: string
          holder_email?: string | null
          holder_name?: string | null
          holder_phone?: string | null
          id?: string
          issued_by?: string | null
          kind?: Database["public"]["Enums"]["ticket_kind"]
          order_id?: string | null
          order_position?: number | null
          rrpp_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          ticket_type_id?: string | null
          transferred_at?: string | null
          updated_at?: string
          used_at?: string | null
          used_by?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tickets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_rrpp_id_fkey"
            columns: ["rrpp_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_ticket_type_id_fkey"
            columns: ["ticket_type_id"]
            isOneToOne: false
            referencedRelation: "ticket_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_rewards_ranking: {
        Args: { _season_id: string }
        Returns: {
          attendances: number
          balance: number
          email: string | null
          full_name: string
          is_rrpp: boolean
          phone: string | null
          points: number
          pos: number
          user_id: string
        }[]
      }
      apply_mp_payment: { Args: { _payment: Json }; Returns: Json }
      cancel_redemption: {
        Args: { _redemption_id: string }
        Returns: undefined
      }
      claim_reward_entry: {
        Args: { _event_id: string; _redemption_id: string }
        Returns: Json
      }
      create_test_event: { Args: never; Returns: string }
      create_ticket_order: {
        Args: {
          _buyer: string
          _event_id: string
          _items: Json
          _redemption_id?: string
        }
        Returns: Json
      }
      deliver_reward: {
        Args: { _event_id: string; _value: string }
        Returns: Json
      }
      delete_test_event: { Args: { _event_id: string }; Returns: undefined }
      door_report: { Args: { _event_id: string }; Returns: Json }
      door_scan: {
        Args: {
          _at?: string
          _client_id: string
          _code_hash?: string
          _device?: string
          _event_id: string
          _method: Database["public"]["Enums"]["scan_method"]
          _offline?: boolean
          _value: string
        }
        Returns: Json
      }
      door_search: {
        Args: { _event_id: string; _query: string }
        Returns: {
          holder: string | null
          id: string
          issuer: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_position: number | null
          sector: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          used_at: string | null
        }[]
      }
      door_stats: { Args: { _event_id: string }; Returns: Json }
      door_sync: {
        Args: {
          _device?: string
          _event_id: string
          _pending?: number
          _since?: string
          _tickets?: number
        }
        Returns: Json
      }
      door_undo: {
        Args: { _client_id: string; _device: string }
        Returns: Json
      }
      event_dashboard: { Args: { _event_id: string }; Returns: Json }
      event_going_counts: {
        Args: { _event_ids: string[] }
        Returns: {
          event_id: string
          going: number
        }[]
      }
      event_live_numbers: { Args: { _event_id: string }; Returns: Json }
      event_rrpp_board: {
        Args: { _event_id: string }
        Returns: {
          email: string | null
          enabled: boolean
          extra: number
          full_name: string
          issued: number
          manager_id: string | null
          manager_name: string | null
          phone: string | null
          rrpp_id: string
          story_1: boolean
          story_2: boolean
          passed: number
          used: number
        }[]
      }
      event_sales_summary: {
        Args: { _event_id: string }
        Returns: {
          friends: number
          name: string
          on_sale: boolean
          price: number
          quantity: number | null
          reserved: number
          revenue: number
          sold: number
          ticket_type_id: string
        }[]
      }
      event_ticket_offer: {
        Args: { _event_id: string }
        Returns: {
          available: number | null
          description: string | null
          name: string
          on_sale: boolean
          price: number
          sales_start_at: string | null
          service_fee_percent: number
          ticket_type_id: string
        }[]
      }
      friend_ticket_offer: {
        Args: { _code: string }
        Returns: {
          available: number | null
          description: string | null
          event_slug: string
          full_price: number
          name: string
          on_sale: boolean
          price: number
          sales_start_at: string | null
          service_fee_percent: number
          ticket_type_id: string
        }[]
      }
      my_rrpp_link: { Args: never; Returns: string }
      reset_rrpp_link: { Args: never; Returns: string }
      rrpp_link_valid: { Args: { _code: string }; Returns: boolean }
      join_rrpp: { Args: { _code: string; _full_name: string; _phone: string; _instagram: string }; Returns: undefined }
      reset_friend_link: { Args: { _ticket_type_id: string }; Returns: string | null }
      get_redemption_by_code: {
        Args: { _code: string }
        Returns: {
          created_at: string
          delivered_at: string | null
          holder: string | null
          kind: Database["public"]["Enums"]["reward_kind"]
          name: string
          photo_path: string | null
          status: Database["public"]["Enums"]["redemption_status"]
          window_end: string | null
          window_start: string | null
        }[]
      }
      get_rrpp_pass: {
        Args: { _code: string }
        Returns: {
          active: boolean
          code: string
          dates: Json
          holder_name: string
          season_name: string | null
        }[]
      }
      get_ticket_by_code: {
        Args: { _code: string }
        Returns: {
          event_flyer_path: string
          event_name: string
          event_slug: string
          event_starts_at: string
          event_status: Database["public"]["Enums"]["event_status"]
          event_venue: string
          holder_name: string
          late_fee: number | null
          late_from: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_position: number | null
          order_tickets: number
          sector: string
          status: Database["public"]["Enums"]["ticket_status"]
          used_at: string
        }[]
      }
      issue_invitation: {
        Args: {
          _event_id: string
          _holder_email?: string
          _holder_name: string
          _holder_phone?: string
          _ticket_type_id?: string
        }
        Returns: {
          code: string
          created_at: string
          event_id: string
          holder_email: string | null
          holder_name: string | null
          holder_phone: string | null
          id: string
          issued_by: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_id: string | null
          rrpp_id: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          ticket_type_id: string | null
          transferred_at: string | null
          updated_at: string
          used_at: string | null
          used_by: string | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "tickets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      issue_invitations: {
        Args: {
          _event_id: string
          _holder_email?: string
          _holder_name: string
          _holder_phone?: string
          _quantity?: number
          _ticket_type_id?: string
        }
        Returns: {
          code: string
          created_at: string
          event_id: string
          holder_email: string | null
          holder_name: string | null
          holder_phone: string | null
          id: string
          issued_by: string | null
          kind: Database["public"]["Enums"]["ticket_kind"]
          order_id: string | null
          rrpp_id: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          ticket_type_id: string | null
          transferred_at: string | null
          updated_at: string
          used_at: string | null
          used_by: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "tickets"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_discounts: {
        Args: { _event_id: string }
        Returns: {
          discount_percent: number
          id: string
          name: string
        }[]
      }
      my_redemption_windows: {
        Args: Record<PropertyKey, never>
        Returns: {
          redemption_id: string
          window_end: string | null
          window_start: string | null
        }[]
      }
      my_rewards: { Args: Record<PropertyKey, never>; Returns: Json }
      redeem_reward: {
        Args: { _event_id?: string; _reward_id: string }
        Returns: Json
      }
      reveal_event: { Args: { _event_id: string }; Returns: string }
      reward_entry_events: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_id: string
          free_left: number | null
          name: string
          slug: string
          starts_at: string
        }[]
      }
      rewards_catalog: {
        Args: Record<PropertyKey, never>
        Returns: {
          available: boolean
          caja_options: string[] | null
          description: string
          discount_percent: number | null
          id: string
          kind: Database["public"]["Enums"]["reward_kind"]
          name: string
          photo_path: string | null
          points: number
          stock: number | null
          unavailable_reason: string | null
          window_end: string | null
          window_start: string | null
        }[]
      }
      rewards_ranking: {
        Args: { _limit?: number; _season_id?: string }
        Returns: {
          attendances: number
          is_me: boolean
          name: string
          points: number
          pos: number
        }[]
      }
      rrpp_guests: {
        Args: { _event_id: string }
        Returns: {
          holder_email: string | null
          holder_name: string | null
          id: string
          status: Database["public"]["Enums"]["ticket_status"]
          used_at: string | null
        }[]
      }
      rrpp_event_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          cap: number | null
          cap_used: number
          enabled: boolean
          event_id: string
          in_hand: number
          manager_name: string | null
          manager_phone: string | null
          pass_code: string | null
          quota: number
          spare: number
          used: number
        }[]
      }
      season_event_numbers: {
        Args: { _season_id: string }
        Returns: {
          courtesies: number
          entries: number
          event_id: string
          issued: number
          sold: number
        }[]
      }
      set_current_season: { Args: { _season_id: string }; Returns: undefined }
      deliver_rrpp_qrs: {
        Args: { _change?: boolean; _event_id: string; _quantity: number; _rrpp_ids: string[] }
        Returns: number
      }
      reset_test_event: { Args: { _event_id: string }; Returns: undefined }
      set_rrpp_access: {
        Args: {
          _enabled: boolean
          _event_id: string
          _extra?: number
          _rrpp_ids: string[]
        }
        Returns: number
      }
      set_rrpp_manager: {
        Args: { _manager_id: string | null; _rrpp_ids: string[] }
        Returns: number
      }
      set_user_profile: {
        Args: {
          _profile: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: undefined
      }
      transfer_ticket: {
        Args: {
          _from: string
          _ticket_id: string
          _to_email: string
          _to_name?: string
        }
        Returns: Json
      }
      set_story_check: {
        Args: { _done: boolean; _event_id: string; _rrpp_id: string; _story: number }
        Returns: undefined
      }
      test_door_burst: { Args: { _count: number; _event_id: string }; Returns: number }
      validate_access: {
        Args: {
          _event_id: string
          _method: Database["public"]["Enums"]["scan_method"]
          _value: string
        }
        Returns: Json
      }
      order_passed_tickets: {
        Args: { _order_id: string }
        Returns: {
          holder_name: string | null
          id: string
          order_position: number | null
          sector: string | null
        }[]
      }
      resend_order_email: { Args: { _order_id: string }; Returns: string }
      void_ticket: { Args: { _ticket_id: string }; Returns: undefined }
    }
    Enums: {
      app_role: "cliente" | "rrpp" | "organizador" | "acreditador" | "barra"
      event_status: "borrador" | "publicado" | "cancelado"
      nfc_card_status: "activa" | "bloqueada"
      nfc_card_type: "ntag424_dna" | "generica"
      order_kind: "entradas" | "bebidas"
      order_status:
        | "pendiente"
        | "pagado"
        | "entregado"
        | "cancelado"
        | "reembolsado"
      payment_status:
        | "pendiente"
        | "aprobado"
        | "rechazado"
        | "reembolsado"
        | "cancelado"
      points_reason:
        | "asistencia"
        | "compra"
        | "ajuste"
        | "premio"
        | "registro"
        | "racha"
        | "asistencia_perfecta"
        | "qr_extra"
        | "invitado_rrpp"
        | "devolucion"
        | "canje"
        | "canje_devolucion"
      redemption_status: "pendiente" | "entregado" | "usado" | "cancelado"
      reward_kind: "retiro" | "entrada" | "descuento" | "caja"
      scan_method: "qr" | "nfc" | "manual"
      scan_result: "permitido" | "rechazado"
      ticket_kind: "entrada" | "invitacion" | "rrpp" | "premio"
      ticket_status: "valido" | "usado" | "anulado"
      ticket_type_kind: "venta" | "cortesia"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["cliente", "rrpp", "organizador", "acreditador", "barra"],
      event_status: ["borrador", "publicado", "cancelado"],
      nfc_card_status: ["activa", "bloqueada"],
      nfc_card_type: ["ntag424_dna", "generica"],
      order_kind: ["entradas", "bebidas"],
      order_status: [
        "pendiente",
        "pagado",
        "entregado",
        "cancelado",
        "reembolsado",
      ],
      payment_status: [
        "pendiente",
        "aprobado",
        "rechazado",
        "reembolsado",
        "cancelado",
      ],
      points_reason: [
        "asistencia",
        "compra",
        "ajuste",
        "premio",
        "registro",
        "racha",
        "asistencia_perfecta",
        "qr_extra",
        "invitado_rrpp",
        "devolucion",
        "canje",
        "canje_devolucion",
      ],
      redemption_status: ["pendiente", "entregado", "usado", "cancelado"],
      reward_kind: ["retiro", "entrada", "descuento", "caja"],
      scan_method: ["qr", "nfc", "manual"],
      scan_result: ["permitido", "rechazado"],
      ticket_kind: ["entrada", "invitacion", "rrpp", "premio"],
      ticket_status: ["valido", "usado", "anulado"],
      ticket_type_kind: ["venta", "cortesia"],
    },
  },
} as const
