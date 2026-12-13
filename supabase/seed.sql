-- Starting list supplied by project owner. UNVERIFIED: no coordinates, addresses or numbers yet.
-- General Santos City and Cotabato City are modeled as province-level (HUC) entries; confirm BFP-12 grouping.
insert into provinces(name,is_huc) values
 ('South Cotabato',false),('Cotabato Province',false),('Sultan Kudarat',false),('Sarangani',false),
 ('General Santos City',true),('Cotabato City',true);

insert into cities_municipalities(name,province_id,is_city)
select v.name, p.id, v.is_city from (values
 ('Koronadal City','South Cotabato',true),('Polomolok','South Cotabato',false),('Tupi','South Cotabato',false),
 ('Kidapawan City','Cotabato Province',true),('Midsayap','Cotabato Province',false),
 ('Tacurong City','Sultan Kudarat',true),('Isulan','Sultan Kudarat',false),
 ('Alabel','Sarangani',false),('Glan','Sarangani',false),
 ('General Santos City','General Santos City',true),('Cotabato City','Cotabato City',true)
) v(name,prov,is_city) join provinces p on p.name=v.prov;

insert into fire_stations(official_name,province_id,city_municipality_id,address,is_verified,data_source)
select c.name||' Fire Station', c.province_id, c.id, 'ADDRESS PENDING', false, 'Owner-provided list; awaiting BFP-12 verification'
from cities_municipalities c;
