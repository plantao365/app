export { TEAM_HEADER, requireTeam, teamMiddleware } from './middleware.js';
export { createTeamsRouter } from './router.js';
export {
  TeamsError,
  createTeam,
  listAccessibleTeams,
  setTeamMemberTx,
  teamUserIds,
  type TeamDto,
} from './service.js';
