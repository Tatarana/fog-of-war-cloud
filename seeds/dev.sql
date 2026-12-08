-- Dados FICTÍCIOS para o ambiente local. Nunca coloque campanhas reais aqui (docs/ambiente-local.md §1).
-- Datas fixas (01/01/2026 00:00 UTC = 1767225600000) para o seed ser reprodutível.

INSERT INTO usuarios (id, email, nome, criado_em) VALUES
  ('u-dono',    'dono@dev.local',    'Dona de Teste',    1767225600000),
  ('u-mestre',  'mestre@dev.local',  'Mestre de Teste',  1767225600000),
  ('u-jogador', 'jogador@dev.local', 'Jogador de Teste', 1767225600000);

INSERT INTO identidades (usuario_id, provedor, sub, email_provedor, criado_em) VALUES
  ('u-dono',    'dev', 'dono',    'dono@dev.local',    1767225600000),
  ('u-mestre',  'dev', 'mestre',  'mestre@dev.local',  1767225600000),
  ('u-jogador', 'dev', 'jogador', 'jogador@dev.local', 1767225600000);

INSERT INTO campanhas (id, nome, criado_em) VALUES
  ('c-cripta', 'Cripta de Teste', 1767225600000);

INSERT INTO membros (campanha_id, usuario_id, papel, slot_jogador, criado_em) VALUES
  ('c-cripta', 'u-dono',    'dono',    NULL, 1767225600000),
  ('c-cripta', 'u-mestre',  'mestre',  NULL, 1767225600000),
  ('c-cripta', 'u-jogador', 'jogador', 0,    1767225600000);

INSERT INTO jogadores (campanha_id, slot, nome, usuario_id) VALUES
  ('c-cripta', 0, 'Aventureira', 'u-jogador'),
  ('c-cripta', 1, 'Guerreiro',   NULL);

-- Mapa 1000 x 700 px com grid de 50 px (5 ft). Paredes no formato da v1: {a:[x,y], b:[x,y], door, open}.
INSERT INTO mapas (id, campanha_id, nome, ordem, largura, altura, estado_json, imagem_key, atualizado_em) VALUES
  ('m-salao', 'c-cripta', 'Salão da Cripta', 0, 1000, 700,
   json('{
     "walls": [
       {"a":[100,100],"b":[600,100]}, {"a":[600,100],"b":[600,300]}, {"a":[600,400],"b":[600,600]},
       {"a":[600,600],"b":[100,600]}, {"a":[100,600],"b":[100,100]},
       {"a":[600,300],"b":[600,400],"door":true,"open":false},
       {"a":[600,250],"b":[900,250]}, {"a":[900,250],"b":[900,450]}, {"a":[900,450],"b":[600,450]}
     ],
     "tokPos": [{"x":200,"y":350,"torch":true,"infra":0}, {"x":250,"y":400,"torch":false,"infra":60}],
     "crit": [{"id":"k1","name":"Esqueleto","kind":"monster","x":750,"y":350,"show":false,"scale":1,"torch":false,"cold":true}],
     "grid": {"px":50,"ox":0,"oy":0,"pl":10,"objs":[],"lights":[],"pins":[]}
   }'),
   'campanhas/c-cripta/mapas/m-salao/imagem/5376eb4122c95a268382920aa0c3b6d1d835aab60476e944cd24aa6553eb4b3a', 1767225600000);
