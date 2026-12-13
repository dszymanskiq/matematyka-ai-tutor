<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;
use RuntimeException;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        $email = Str::lower(trim((string) config('demo.email')));
        $password = (string) config('demo.password');

        if (! filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
            throw new RuntimeException('Set DEMO_EMAIL to a valid email address and provide DEMO_PASSWORD.');
        }

        User::firstOrCreate(
            ['email' => $email],
            ['name' => 'Demo User', 'password' => $password],
        );
    }
}
