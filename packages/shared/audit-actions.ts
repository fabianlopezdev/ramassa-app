/**
 * Every action the database writes to audit_log, grouped for the filter of the
 * dashboard's audit log (RAPP-1003). Each code has a label in the `admin`
 * catalogs under `auditActions`; `audit-actions.test.ts` fails when a migration
 * writes a code that is missing here.
 */
export const AUDIT_ACTION_GROUPS = [
  {
    key: 'people',
    codes: [
      'profile.activate',
      'profile.anonymize',
      'profile.banner_updated',
      'profile.custom_answers_update',
      'profile.deactivate',
      'profile.delete',
      'profile.delete_test_player',
      'profile.intake_questions_update',
      'profile.media_purged',
      'profile.prior_seasons',
      'profile.update',
      'profile.view',
      'profile.view_sensitive',
    ],
  },
  {
    key: 'access',
    codes: [
      'account.create',
      'account.password_reset',
      'auth.test_sign_in',
      'sessions.sign_out_everywhere',
    ],
  },
  {
    key: 'team',
    codes: [
      'invite.create',
      'invite.join_link',
      'invite.renew',
      'invite.revoke',
      'player_preview.start',
      'staff.invite',
      'staff.remove',
      'staff.role_change',
      'team.permissions_update',
      'team.preset_delete',
      'team.preset_save',
      'team.second_factor_reset',
      'team.test_account_update',
    ],
  },
  {
    key: 'consents',
    codes: [
      'app_terms.draft_discarded',
      'app_terms.draft_saved',
      'app_terms.publish',
      'authorization.draft_discarded',
      'authorization.draft_saved',
      'authorization.paper',
      'authorization.publish',
      'authorization.sign',
      'consent.archive',
      'consent.change',
      'consent.health_answer_erased',
      'consent.move',
      'consent.place',
      'consent.placement_remove',
      'consent.placement_save',
      'consent.placement_wording',
      'consent.save',
      'consent.staff_record',
      'walk_in.confirmed',
      'walk_in.discarded',
      'walk_in.merged',
      'walk_in.submit',
    ],
  },
  {
    key: 'forms',
    codes: [
      'custom_form.archive',
      'custom_form.create',
      'custom_form.new_version',
      'custom_form.publish',
      'custom_form.recipients',
      'custom_form.save',
      'custom_form.screen_archive',
      'custom_form.screen_attachments',
      'custom_form.screen_save',
      'custom_form.screens_reorder',
      'custom_form.send',
      'custom_form.team_filled',
      'form_block.texts',
      'intake.answer_set_aside',
      'intake.block_remove',
      'intake.block_save',
      'intake.builtin_holder_create',
      'intake.builtin_override',
      'intake.builtin_screen_save',
      'intake.custom_required_save',
      'intake.entity_answers_adopted',
      'intake.field_archive',
      'intake.field_change',
      'intake.field_move',
      'intake.field_place',
      'intake.field_protection_lowered',
      'intake.field_save',
      'intake.flow_reorder',
      'intake.placement_remove',
      'intake.placement_save',
      'intake.placements_reorder',
      'intake.preset_delete',
      'intake.preset_save',
      'intake.question_archive',
      'intake.question_save',
      'intake.questions_reorder',
      'intake.required_question_save',
      'intake.screen_archive',
      'intake.screen_condition',
      'intake.screen_delete',
      'intake.screen_hide',
      'intake.screen_save',
      'intake.screens_reorder',
      'intake.section_save',
      'intake.sections_reorder',
      'onboarding.export',
      'onboarding.form_chain',
      'onboarding.import',
      'onboarding.new_version',
      'survey.question_save',
      'survey.settings_save',
      'survey_response_completed',
    ],
  },
  {
    key: 'exports',
    codes: ['data_export.default', 'data_export.full', 'survey_export'],
  },
  {
    key: 'communication',
    codes: [
      'gallery.hide',
      'gallery.show',
      'internal_document.create',
      'targeted_notification_sent',
    ],
  },
  {
    key: 'organization',
    codes: [
      'organization.document_explanation_update',
      'organization.settings_update',
      'season.create',
      'season.current',
      'stock.count',
      'stock.item_save',
    ],
  },
  {
    key: 'tests',
    codes: ['test_player.scenario'],
  },
] as const satisfies readonly { readonly key: string; readonly codes: readonly string[] }[];

export type AuditActionGroupKey = (typeof AUDIT_ACTION_GROUPS)[number]['key'];

/**
 * Codes with a label and no place in the filter. Entities are parked until
 * they roll out (handoff of 2026-12-08, section 8); their old rows still read well.
 */
export const AUDIT_ACTION_CODES_WITHOUT_FILTER = [
  'entity.access',
  'entity.collaborator_access',
  'entity.collaborator_invite',
  'entity.create',
] as const;

export const AUDIT_ACTION_CODES: readonly string[] = [
  ...AUDIT_ACTION_GROUPS.flatMap((group) => group.codes),
  ...AUDIT_ACTION_CODES_WITHOUT_FILTER,
];

/** Every target type the database writes to audit_log. */
export const AUDIT_TARGET_TYPES = [
  'profile',
  'custom_form',
  'custom_form_screen',
  'intake_screen',
  'screen',
  'organization',
  'consent',
  'profile_field',
  'form_block',
  'custom_question',
  'intake_state_preset',
  'profile_section',
  'season',
  'invite',
  'collaborating_entity',
  'internal_document',
  'app_terms_version',
  'authorization_version',
  'authorization_signature',
  'walk_in_signing',
  'stock_count',
  'equipment_item_type',
  'permission_preset',
  'entity_referral',
  'media_item',
  'data_export',
  'survey',
  'targeted_notification_send',
] as const;

export const auditActionLabelKey = (code: string) => `auditActions.${code}`;
export const auditActionGroupLabelKey = (key: string) => `auditActionGroups.${key}`;
export const auditTargetTypeLabelKey = (type: string) => `auditTargetTypes.${type}`;
