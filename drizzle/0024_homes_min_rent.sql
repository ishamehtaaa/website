UPDATE `home_settings` SET `body` = json_set(`body`, '$.minRent', 1500) WHERE json_extract(`body`, '$.minRent') < 1500;
