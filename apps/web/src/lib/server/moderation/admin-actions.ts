import {
  moderationDecisions,
  type ModerationDecisionName,
} from '@mesaaberta/core/server/moderation/decisions';
import { moderationAction } from './form-action';

/**
 * One admin console action: the api Worker makes the decision (`/v1/admin/moderation/<name>`) with
 * the schema core shares, which also checks the form here; `fields` are the text fields it posts.
 * Only admins get in.
 */
function decide(name: ModerationDecisionName, fields: readonly string[]) {
  const { schema } = moderationDecisions[name];
  return moderationAction(
    schema,
    fields,
    {
      path: `/v1/admin/moderation/${name}`,
      // The api checks the form with the same schema, so a list goes back to the text it came as.
      body: (data) =>
        Object.fromEntries(
          Object.entries(data).map(([field, value]) => [
            field,
            Array.isArray(value) ? value.join(',') : value,
          ]),
        ),
    },
    { admin: true },
  );
}

/** The decisions on one report, for `/admin/reports/[id]`. */
export const reportActions = {
  review: decide('report.review', ['id']),
  accept: decide('report.accept', ['id', 'note']),
  dismiss: decide('report.dismiss', ['id', 'note']),
  closeTable: decide('report.closeTable', ['id', 'note']),
  removeCrowdfunding: decide('report.removeCrowdfunding', ['id', 'reason', 'note', 'reportId']),
  removePartner: decide('report.removePartner', ['id', 'reason', 'note', 'reportId']),
  removePlace: decide('place.remove', ['id', 'reason', 'note', 'reportId']),
  restorePlace: decide('place.restore', ['id', 'note', 'reportId']),
  ban: decide('report.ban', ['id', 'duration', 'reason']),
};

/** Grouping bugs about the same problem and taking one out, for `/admin/bugs`. */
export const bugActions = {
  group: decide('bug.group', ['ids']),
  ungroup: decide('bug.ungroup', ['id']),
};

/** Banning and revoking from the user's page, `/admin/users/[id]`. */
export const accountActions = {
  ban: decide('account.ban', ['profileId', 'duration', 'reason']),
  revoke: decide('account.revoke', ['profileId']),
};

/** Giving a badge by hand, giving one back or taking it away, from `/admin/users/[id]`. */
export const badgeActions = {
  grantBadge: decide('badge.grant', ['profileId', 'badgeId', 'reason']),
  revokeBadge: decide('badge.revoke', ['profileId', 'badgeId', 'reason']),
};

/** A badge's rule, from `/admin/badges/[id]/rule`. */
export const badgeRuleActions = {
  save: decide('badge.saveRule', ['badgeId', 'count', 'kind', 'modality', 'goal', 'reason']),
  reset: decide('badge.resetRule', ['badgeId', 'reason']),
  pause: decide('badge.pause', ['badgeId', 'reason']),
  resume: decide('badge.resume', ['badgeId', 'reason']),
};

/** Taking a campaign down from the crowdfunding list, `/admin/crowdfunding`. */
export const crowdfundingActions = {
  remove: decide('crowdfunding.remove', ['id', 'reason', 'note']),
};

/** Approving, rejecting and correcting the kinds of partners from the list, `/admin/partners`. */
export const partnerActions = {
  approve: decide('partner.approve', ['id']),
  remove: decide('partner.remove', ['id', 'reason', 'note']),
  setTypes: decide('partner.setTypes', ['id', 'types']),
};

/** Approving, turning down and removing tools from `/admin/tools`. */
export const toolActions = {
  approve: decide('tool.approve', ['id']),
  remove: decide('tool.remove', ['id', 'reason', 'note']),
};

/** Approving, rejecting and removing places from the "Onde jogar" queue, `/admin/places`. */
export const placeActions = {
  approve: decide('place.approve', ['id']),
  remove: decide('place.remove', ['id', 'reason', 'note']),
  restore: decide('place.restore', ['id', 'note']),
  removeOwner: decide('place.removeOwner', ['id']),
};

/** Approving and rejecting "Este lugar é seu?" claims, `/admin/places/claims`. */
export const placeClaimActions = {
  approve: decide('place.approveClaim', ['id']),
  reject: decide('place.rejectClaim', ['id', 'note']),
};

/** Places shown as a partner's, from `/admin/places/links`. */
export const placeLinkActions = {
  approve: decide('place.approveLink', ['id']),
  reject: decide('place.rejectLink', ['id', 'note']),
};

/** Closing a table from the tables list, `/admin/tables`. */
export const tableActions = {
  close: decide('table.close', ['tableId', 'note']),
};
