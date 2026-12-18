// Both the site and the interactive wireframes use the same counting rules.
export function dashboardCounters(rooms, approvals, goals) {
  const staff = rooms.flatMap(room => room.agents.map(agent => ({
    title: agent.name, detail: room.name, status: agent.status
  })));
  const completedGoals = goals.filter(goal => goal.done).length;
  const approvalRows = status => approvals.filter(item => item.status === status)
    .map(item => ({title: item.title, detail: item.who}));
  return [
    {id: 'staff', label: '전체 직원', rows: staff},
    {id: 'working', label: '작업 중인 직원', rows: staff.filter(agent => agent.status === 'run')},
    {id: 'pending', label: '결재 대기', rows: approvalRows('pending')},
    {id: 'done', label: '승인 완료', rows: approvalRows('approved')},
    {id: 'goals', label: '목표 달성', value: completedGoals + '/' + goals.length,
      rows: goals.map(goal => ({title: goal.text, detail: goal.done ? '달성' : '진행 중'}))}
  ];
}
