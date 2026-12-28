-- Новогодний замес: схема базы данных и RPC-функции.
-- Вставьте весь файл в Supabase → SQL Editor → New query → Run.
-- Для небольшого семейного события используется код комнаты + секрет ведущего/игрока.
-- Важно: это стартовая реализация; перед публичным коммерческим запуском стоит провести аудит безопасности.

create extension if not exists pgcrypto;

create table if not exists public.nz_rooms (
  code text primary key,
  host_token text not null,
  status text not null default 'lobby' check (status in ('lobby','playing','finished')),
  round_index integer not null default 1,
  question_index integer not null default 0,
  question_revealed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.nz_players (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.nz_rooms(code) on delete cascade,
  name text not null,
  player_token text not null,
  score integer not null default 0,
  joined_at timestamptz not null default now(),
  unique(room_code, name),
  unique(room_code, player_token)
);

create table if not exists public.nz_questions (
  id bigint generated always as identity primary key,
  round_index integer not null,
  question_index integer not null,
  round_name text not null,
  question_text text not null,
  options jsonb not null,
  answer_index integer not null,
  points integer not null default 1,
  explanation text not null default '',
  unique(round_index, question_index)
);

create table if not exists public.nz_answers (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.nz_rooms(code) on delete cascade,
  player_token text not null,
  question_id bigint not null references public.nz_questions(id),
  answer_index integer not null,
  is_correct boolean,
  unique(room_code, player_token, question_id)
);

alter table public.nz_rooms enable row level security;
alter table public.nz_players enable row level security;
alter table public.nz_questions enable row level security;
alter table public.nz_answers enable row level security;

-- Клиент не читает таблицы напрямую: взаимодействие идёт через функции ниже.
revoke all on public.nz_rooms, public.nz_players, public.nz_questions, public.nz_answers from anon, authenticated;

create or replace function public.nz_create_room(p_code text, p_host_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if length(p_code) <> 6 or length(p_host_token) < 20 then raise exception 'Некорректный код комнаты'; end if;
  insert into nz_rooms(code, host_token) values (upper(p_code), p_host_token);
  return jsonb_build_object('ok', true, 'code', upper(p_code));
end $$;

create or replace function public.nz_join_room(p_code text, p_name text, p_player_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  select status into v_status from nz_rooms where code = upper(p_code);
  if not found then raise exception 'Комната не найдена. Проверьте код.'; end if;
  if v_status <> 'lobby' then raise exception 'Игра уже началась.'; end if;
  if p_name not in ('Настя','Сережа','Вика','Мама') then raise exception 'Неизвестный игрок.'; end if;
  if (select count(*) from nz_players where room_code=upper(p_code)) >= 4
     and not exists(select 1 from nz_players where room_code=upper(p_code) and name=p_name) then
    raise exception 'В комнате уже четыре игрока.';
  end if;
  insert into nz_players(room_code,name,player_token)
  values(upper(p_code),p_name,p_player_token)
  on conflict(room_code,name) do update set player_token=excluded.player_token;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.nz_get_state(p_code text, p_player_token text default null, p_host_token text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r nz_rooms%rowtype; q nz_questions%rowtype; v_players jsonb; v_answers jsonb; v_question jsonb;
begin
  select * into r from nz_rooms where code=upper(p_code);
  if not found then raise exception 'Комната не найдена.'; end if;
  if p_host_token is distinct from r.host_token and not exists(
    select 1 from nz_players where room_code=r.code and player_token=p_player_token
  ) then raise exception 'Нет доступа к этой комнате.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('name',name,'score',score,'is_me',(player_token=p_player_token))), '[]'::jsonb)
  into v_players from nz_players where room_code=r.code;

  select * into q from nz_questions where round_index=r.round_index and question_index=r.question_index;
  if q.id is not null then
    v_question := jsonb_build_object('id',q.id,'round',q.round_name,'text',q.question_text,
      'options',q.options,'points',q.points,
      'answer_index',case when r.question_revealed and p_host_token=r.host_token then q.answer_index
                          when r.question_revealed then q.answer_index else null end,
      'explanation',case when r.question_revealed then q.explanation else null end);
  else v_question := null; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'player_name',(select name from nz_players where room_code=r.code and player_token=a.player_token),
    'is_mine',(a.player_token=p_player_token),
    'is_correct',case when r.question_revealed and a.player_token=p_player_token then a.is_correct else null end
  )), '[]'::jsonb) into v_answers
  from nz_answers a where a.room_code=r.code and a.question_id=q.id;

  return jsonb_build_object(
    'room',jsonb_build_object('status',r.status,'round_index',r.round_index,'question_index',r.question_index,'question_revealed',r.question_revealed),
    'players',v_players,'answers',v_answers,'question',v_question
  );
end $$;

create or replace function public.nz_start_game(p_code text, p_host_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from nz_rooms where code=upper(p_code) and host_token=p_host_token) then raise exception 'Нет прав ведущего.'; end if;
  if (select count(*) from nz_players where room_code=upper(p_code)) <> 4 then raise exception 'Для старта нужны все четыре игрока.'; end if;
  update nz_rooms set status='playing',round_index=1,question_index=0,question_revealed=false where code=upper(p_code);
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.nz_submit_answer(p_code text, p_player_token text, p_answer_index integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r nz_rooms%rowtype; q nz_questions%rowtype;
begin
  select * into r from nz_rooms where code=upper(p_code);
  if not found or r.status <> 'playing' then raise exception 'Сейчас нельзя отвечать.'; end if;
  if r.question_revealed then raise exception 'Ответ уже раскрыт.'; end if;
  if not exists(select 1 from nz_players where room_code=r.code and player_token=p_player_token) then raise exception 'Игрок не найден.'; end if;
  select * into q from nz_questions where round_index=r.round_index and question_index=r.question_index;
  if q.id is null then raise exception 'Вопрос не найден.'; end if;
  if p_answer_index < 0 or p_answer_index >= jsonb_array_length(q.options) then raise exception 'Некорректный вариант.'; end if;
  insert into nz_answers(room_code,player_token,question_id,answer_index)
  values(r.code,p_player_token,q.id,p_answer_index)
  on conflict(room_code,player_token,question_id) do update set answer_index=excluded.answer_index, is_correct=null;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.nz_reveal_answer(p_code text, p_host_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r nz_rooms%rowtype; q nz_questions%rowtype;
begin
  select * into r from nz_rooms where code=upper(p_code) and host_token=p_host_token for update;
  if not found then raise exception 'Нет прав ведущего.'; end if;
  if r.question_revealed then raise exception 'Ответ уже раскрыт.'; end if;
  select * into q from nz_questions where round_index=r.round_index and question_index=r.question_index;
  if q.id is null then raise exception 'Вопрос не найден.'; end if;
  update nz_answers set is_correct=(answer_index=q.answer_index)
    where room_code=r.code and question_id=q.id;
  update nz_players p set score=p.score+q.points
    from nz_answers a where a.room_code=r.code and a.question_id=q.id
      and a.player_token=p.player_token and a.is_correct=true;
  update nz_rooms set question_revealed=true where code=r.code;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.nz_next_question(p_code text, p_host_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r nz_rooms%rowtype; next_round integer; next_q integer;
begin
  select * into r from nz_rooms where code=upper(p_code) and host_token=p_host_token for update;
  if not found then raise exception 'Нет прав ведущего.'; end if;
  if not r.question_revealed then raise exception 'Сначала раскройте ответ.'; end if;
  next_round:=r.round_index; next_q:=r.question_index+1;
  if not exists(select 1 from nz_questions where round_index=next_round and question_index=next_q) then
    next_round:=r.round_index+1; next_q:=0;
  end if;
  if not exists(select 1 from nz_questions where round_index=next_round and question_index=next_q) then
    update nz_rooms set status='finished' where code=r.code;
    return jsonb_build_object('finished',true);
  end if;
  update nz_rooms set round_index=next_round,question_index=next_q,question_revealed=false where code=r.code;
  return jsonb_build_object('ok',true);
end $$;

grant execute on function public.nz_create_room(text,text) to anon, authenticated;
grant execute on function public.nz_join_room(text,text,text) to anon, authenticated;
grant execute on function public.nz_get_state(text,text,text) to anon, authenticated;
grant execute on function public.nz_start_game(text,text) to anon, authenticated;
grant execute on function public.nz_submit_answer(text,text,integer) to anon, authenticated;
grant execute on function public.nz_reveal_answer(text,text) to anon, authenticated;
grant execute on function public.nz_next_question(text,text) to anon, authenticated;

insert into public.nz_questions(round_index,question_index,round_name,question_text,options,answer_index,points,explanation) values
(1,0,'Новогодний разогрев','Какой город традиционно считается родиной Деда Мороза в России?','["Великий Устюг","Кострома","Вологда","Архангельск"]',0,1,'Официальная резиденция российского Деда Мороза находится в Великом Устюге.'),
(1,1,'Новогодний разогрев','Какой салат чаще всего называют главным новогодним салатом?','["Винегрет","Оливье","Цезарь","Мимоза"]',1,1,'Оливье давно стал одним из главных символов новогоднего стола.'),
(1,2,'Новогодний разогрев','Как зовут внучку Деда Мороза?','["Метелица","Снежана","Снегурочка","Зимушка"]',2,1,'Конечно, Снегурочка!'),
(1,3,'Новогодний разогрев','Какой месяц открывает календарный год?','["Декабрь","Январь","Февраль","Март"]',1,1,'Январь — первый месяц года.'),
(1,4,'Новогодний разогрев','Что принято загадывать под бой курантов?','["Желание","Пароль от Wi-Fi","Номер телефона","Рецепт оливье"]',0,1,'Желание — желательно такое, чтобы сбылось!'),
(2,0,'Мозг, проснись!','Что становится больше, если его перевернуть вверх ногами?','["Число 6","Снежинка","Ёлочная игрушка","Часы"]',0,1,'Шестёрка превращается в девятку.'),
(2,1,'Мозг, проснись!','У двух отцов и двух сыновей было три мандарина. Каждый получил по одному. Как так?','["Один мандарин был общий","Их было трое: дед, отец и сын","Кто-то отказался","Задача без решения"]',1,2,'Это дед, отец и сын — всего три человека.'),
(2,2,'Мозг, проснись!','Что можно увидеть с закрытыми глазами?','["Сон","Снегопад","Ёлку","Соседа"]',0,1,'Сон!'),
(2,3,'Мозг, проснись!','На столе горели 5 свечей. Две потушили. Сколько свечей осталось?','["3","2","5","0"]',2,1,'Все пять остались, просто две потушили.'),
(2,4,'Мозг, проснись!','Что принадлежит тебе, но другие используют это чаще?','["Имя","Телефон","Плед","Чашка"]',0,2,'Твоё имя.'),
(3,0,'Киношный Новый год','В каком фильме звучит фраза «Какая гадость эта ваша заливная рыба!»?','["Карнавальная ночь","Ирония судьбы","Чародеи","Джентльмены удачи"]',1,1,'Это Ипполит из «Иронии судьбы».'),
(3,1,'Киношный Новый год','Куда отправились герои фильма «Ирония судьбы» по ошибке?','["В Ленинград","В Сочи","В Киев","В Минск"]',0,1,'Женя Лукашин вместо Москвы оказался в Ленинграде.'),
(3,2,'Киношный Новый год','Как зовут главного героя мультфильма «Зима в Простоквашино»?','["Карлсон","Дядя Фёдор","Кот Леопольд","Почтальон Печкин"]',1,1,'Дядя Фёдор вместе с Матроскиным и Шариком встречает Новый год.'),
(3,3,'Киношный Новый год','В каком мультфильме звучит песня «Кабы не было зимы»?','["Ну, погоди!","Зима в Простоквашино","Бременские музыканты","Умка"]',1,2,'Песня звучит в «Зиме в Простоквашино».'),
(3,4,'Киношный Новый год','Как называется волшебный предмет в фильме «Чародеи», который помогает пройти сквозь стены?','["Волшебная палочка","Скатерть-самобранка","Сапоги-скороходы","Шапка-невидимка"]',0,2,'В фильме есть волшебная палочка и другие чудеса НУИНУ.'),
(5,0,'Это вообще правда?','Как называется боязнь пятницы 13-го?','["Арахнофобия","Параскеведекатриафобия","Клаустрофобия","Никтофобия"]',1,2,'Да, у этой фобии действительно есть такое длинное название.'),
(5,1,'Это вообще правда?','Какой из этих фактов о северных оленях верен?','["У них светятся рога","Их глаза меняют цвет в зависимости от сезона","Они не умеют плавать","Они спят стоя всегда"]',1,2,'У северных оленей сезонно меняется отражательная способность глаз.'),
(5,2,'Это вообще правда?','Какой продукт может храниться очень долго при правильных условиях?','["Мёд","Свежая клубника","Молоко","Огурец"]',0,1,'Мёд благодаря составу и низкой влажности может сохраняться очень долго.'),
(5,3,'Это вообще правда?','Сколько сердец у осьминога?','["Одно","Два","Три","Четыре"]',2,2,'У осьминога три сердца.'),
(5,4,'Это вообще правда?','Какой из этих животных умеет спать с одним открытым глазом?','["Дельфин","Ёж","Кролик","Панда"]',0,2,'Дельфины могут отдыхать, отключая по очереди полушария мозга.'),
(6,0,'Финальный замес','Сколько лучей обычно изображают у классической снежинки?','["4","5","6","8"]',2,3,'Кристаллы льда обычно имеют шестикратную симметрию.')
on conflict(round_index,question_index) do nothing;

-- Примечание: для полноценного музыкального блока добавьте отдельные аудиозаписи
-- и 5 музыкальных вопросов через будущую панель управления контентом.
