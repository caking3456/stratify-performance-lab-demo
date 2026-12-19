// Local fixtures use the same summary shape as a completed video assessment.
// Only the isolated demo route loads them. Never send fixtures to the cloud.
export function demoRecords() {
  const series = [
    ['squat','Squat','goblet','bottomKnee',[78,75,74,72,73,71],[1.2,1.4,1.3,1.5,1.6,1.5]],
    ['rdl','Romanian deadlift','dumbbell','hipBend',[90,94,92,96,95,97],[1.7,1.6,1.8,1.9,1.8,2]],
  ];
  return series.flatMap(([id,name,variant,metric,angles,times],j)=>angles.map((average,i)=>({
    assessmentId:'demo-'+id+'-'+i, demo:true, sourceMode:'video_analysis',status:'complete',
    assessedAt:new Date(Date.UTC(2026,10,1+i*7,16-j)).toISOString(),
    assessmentEngineVersion:'set-review-v2',kpiMethodologyVersion:'passport-kpis-v2',
    exercise:{id,name,variant},summary:{repCount:5,usableRepCount:5,
      averageLoweringSeconds:times[i],averageLiftingSeconds:[.8,.9,.7,.8,.9,.8][i],
      averagePauseSeconds:[.1,.2,.2,.1,.3,.2][i],keyMetric:{id:metric,unit:'deg',average},
      tracking:{visibleLandmarksAvailable:true,shakyShare:[.02,.04,.01,.05,.03,.02][i]}}
  }))).sort((a,b)=>b.assessedAt.localeCompare(a.assessedAt));
}
