"use client";
import { useParams } from "next/navigation";
import { ProfileView } from "@/components/profile-view";
export default function UserPage() { return <ProfileView username={useParams<{ username: string }>().username.toLowerCase()} />; }
