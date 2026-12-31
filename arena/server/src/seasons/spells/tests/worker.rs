use super::*;
const DECIDE: &str = r#"
import type {RuleContext,RuleDecisionResult,ChantInkStrike} from '@skyscraper/arena-script-sdk';
export function decide(ctx:RuleContext):RuleDecisionResult{
  const guard = ctx.squad.actors.find(a=>a.role==="guard")!;
  const target = ctx.world.enemies![0];
  return {intents:[{type:"cast",skillId:"ink-strike",actorId:guard.id,targetId:target.id,priority:3}]};
}"#;

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn actual_worker_owns_the_observation_and_names_the_author() {
    let workers = ScriptWorkers::default();
    for (skill, damage) in [
        ("", 16),
        (
            r#"export const chantInkStrike:ChantInkStrike = (input,api)=>{
            const obs=api.observe();
            if(obs.hp===100 && obs.enemyId===input.targetId)api.seal(api.channel(obs));
        };"#,
            16,
        ),
        (
            "export const chantInkStrike:ChantInkStrike = (_,api)=>{ api.observe(); };",
            0,
        ),
    ] {
        let project = SourceProject {
            files: [("main.ts".into(), format!("{DECIDE}\n{skill}"))].into(),
            entry: None,
        };
        let compilation = crate::script_toolchain::compile_project(&project)
            .await
            .unwrap();
        let bundle = compilation["bundle"].clone();
        assert!(bundle.is_object(), "{}", compilation["diagnostics"]);
        let mut game = world();
        let opponent = game.teams.get_mut("p2").unwrap().program.take();
        game.apply(Change::Publish(
            "p1".into(),
            Box::new(PublishedScript {
                project,
                bundle: bundle.clone(),
            }),
        ));
        let decisions = rules::run(&game, &workers).await;
        let res = &decisions["p1"];
        assert_eq!(res.error, None);
        assert_eq!(res.chants.len(), 1);
        let source = res.chants[0].skill_source_hash.clone();
        assert_eq!(source == bundle["sourceHash"], !skill.is_empty());
        game.teams.get_mut("p2").unwrap().program = opponent;
        step(
            &mut game,
            decisions.into_values().next().unwrap(),
            Outcome::default(),
        );
        game.apply(Change::Publish(
            "p1".into(),
            Box::new(PublishedScript {
                project: SourceProject {
                    files: BTreeMap::new(),
                    entry: None,
                },
                bundle: json!({"sourceHash":"replacement","code":"new version"}),
            }),
        ));
        wait(&mut game);
        wait(&mut game);
        assert_eq!(game.actors[FOE].hp, 100 - damage);
        assert_eq!(game.state("p1")["ink"]["last"]["skillSourceHash"], source);
    }
}
