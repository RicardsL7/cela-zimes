#!/usr/bin/env bash
# Parallel test for supabase/shop-1-daily.sql (Nr. 49): two sessions buy two different skins of today's shop at the same
# moment with coins for only one. Exactly one purchase must succeed, the other must get not_enough; the balance never goes
# below zero. Local database only.
# Usage: PGHOST=/tmp PGPORT=5499 PGUSER=postgres bash tests/shop-buy-parallel.sh <database>
set -u
DB="${1:?database name}"
PSQL=(psql -X -q -t -A -d "$DB")
U=5c000000-0000-0000-0000-0000000000c1

cleanup() { "${PSQL[@]}" -c "delete from coin_ledger where user_id = '$U'; delete from user_skins where user_id = '$U';
  delete from user_wallet where user_id = '$U'; delete from auth.users where id = '$U';" >/dev/null 2>&1; }
cleanup
read -r S1 S2 BAL < <("${PSQL[@]}" -F ' ' -v ON_ERROR_STOP=1 -c "
insert into auth.users (id, email, email_confirmed_at) values ('$U', 'par@example.test', now());
select o.items[1], o.items[2], greatest(a.price, b.price) from shop_offer(coin_day_in('Europe/Riga')) o
  join skins a on a.id = o.items[1] join skins b on b.id = o.items[2];") || exit 1
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c "insert into user_wallet (user_id, balance) values ('$U', $BAL);" >/dev/null || exit 1

buy() {  # $1 skin, $2 seconds to hold the transaction open after buying
  "${PSQL[@]}" -c "begin; select set_config('request.jwt.claim.sub', '$U', true); set local role authenticated;
    select shop_buy('$1', gen_random_uuid()); select pg_sleep($2); commit;" 2>&1
}
buy "$S1" 2 > /tmp/cz-shop-par-1.out &
P1=$!
sleep 0.5                                   # session 1 holds the wallet lock; session 2 must wait for it
buy "$S2" 0 > /tmp/cz-shop-par-2.out &
P2=$!
wait $P1 $P2

fails=0
check() { if [ "$2" = "1" ]; then echo "PASS: $1"; else echo "FAIL: $1"; fails=$((fails+1)); fi; }
check "session 1 bought" "$(grep -q '"balance"' /tmp/cz-shop-par-1.out && echo 1)"
check "session 2 got not_enough" "$(grep -q 'not_enough' /tmp/cz-shop-par-2.out && echo 1)"
check "exactly one purchase in the ledger" "$([ "$("${PSQL[@]}" -c "select count(*) from coin_ledger where user_id = '$U' and reason = 'purchase'")" = 1 ] && echo 1)"
check "balance never below zero" "$([ "$("${PSQL[@]}" -c "select (balance >= 0)::int from user_wallet where user_id = '$U'")" = 1 ] && echo 1)"
cleanup
[ $fails -eq 0 ]
