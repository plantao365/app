export { TEAM_HEADER, requireTeam, teamMiddleware } from './middleware.js';
export { createTeamsRouter } from './router.js';
export {
  TeamsError,
  createTeam,
  listAccessibleTeams,
  resolveTeamAccess,
  setTeamMemberTx,
  teamUserIds,
  type TeamDto,
} from './service.js';
