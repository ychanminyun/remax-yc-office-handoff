import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const officePrompts = sqliteTable("office_prompts", {
  id: text().primaryKey().notNull(),
  title: text().notNull(),
  format: text().notNull(),
  body: text().notNull(),
  version: integer().notNull(),
  updatedAt: integer("updated_at").notNull(),
  editor: text().notNull(),
});

export const officeAgentProfiles = sqliteTable("office_agent_profiles", {
  team: text().notNull(),
  agent: text().notNull(),
  profile: text().notNull(),
  version: integer().notNull(),
}, table => [primaryKey({ columns: [table.team, table.agent] })]);

export const officeAppearance = sqliteTable("office_appearance", {
  account: text().primaryKey().notNull(),
  preference: text().notNull(),
});

export const officeEntry = sqliteTable("office_entry", {
  team: text().primaryKey().notNull(),
  allowed: integer().notNull().default(1),
  revision: text().notNull(),
}, table => [check("hq_always_allowed", sql`${table.team} <> 'hq' OR ${table.allowed} = 1`)]);

export const officePeople = sqliteTable("office_people", {
  team: text().primaryKey().notNull(),
  names: text().notNull(),
  revision: text().notNull(),
});

export const officeSharedAssets = sqliteTable("office_shared_assets", {
  id: text().primaryKey().notNull(),
  title: text().notNull(),
  kind: text().notNull(),
  url: text().notNull(),
  note: text().notNull(),
  team: text().notNull(),
  filename: text().notNull(),
  size: integer().notNull(),
  media_type: text().notNull(),
  object_key: text().notNull(),
  visibility: text().$type<"shared" | "admin">().notNull().default("shared"),
  version: integer().notNull(),
  updated_at: integer().notNull(),
  deleted_at: integer(),
  purge_at: integer(),
}, table => [
  index("office_shared_assets_expiry").on(table.purge_at),
  index("office_shared_assets_recency").on(table.deleted_at,table.updated_at),
]);

export const officeAssetGc = sqliteTable("office_asset_gc",{
  object_key: text().primaryKey().notNull(),
  purge_at: integer().notNull(),
},table=>[index("office_asset_gc_expiry").on(table.purge_at)]);

export const officeNotionUploadCalendar = sqliteTable("office_notion_upload_calendar",{
  id: integer().primaryKey(),
  entries: text().notNull().default("[]"),
  syncedAt: integer("synced_at"),
  issue: text().notNull().default(""),
  leaseUntil: integer("lease_until").notNull().default(0),
});

export const officeNotionCalendarOAuth = sqliteTable("office_notion_calendar_oauth",{
  id: integer().primaryKey(),
  config: text().notNull(),
  grant: text().notNull().default(""),
  stateHash: text("state_hash").notNull().default(""),
  sessionHash: text("session_hash").notNull().default(""),
  stateExpiry: integer("state_expiry").notNull().default(0),
});

export const officeProfileRecovery = sqliteTable("office_profile_recovery", {
  team: text().notNull(),
  fingerprint: text().notNull(),
  settings: text().notNull(),
  created: integer().notNull(),
}, table => [primaryKey({columns:[table.team,table.fingerprint]})]);
